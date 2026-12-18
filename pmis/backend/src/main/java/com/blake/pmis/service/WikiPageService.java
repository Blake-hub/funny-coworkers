package com.blake.pmis.service;

import com.blake.pmis.dto.CreateWikiPageRequest;
import com.blake.pmis.dto.UpdateWikiPageRequest;
import com.blake.pmis.dto.WikiPageDTO;
import com.blake.pmis.dto.WikiSearchResponse;
import com.blake.pmis.entity.Notification;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.WikiFolder;
import com.blake.pmis.entity.WikiPage;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.entity.enumeration.WikiVisibility;
import com.blake.pmis.patent.repository.PatentSettingRepository;
import com.blake.pmis.repository.UserRepository;
import com.blake.pmis.repository.WikiFolderRepository;
import com.blake.pmis.repository.WikiPageRepository;
import com.blake.pmis.util.MentionExtractor;
import com.blake.pmis.util.TextDiffUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class WikiPageService {

    private final WikiPageRepository wikiPageRepository;
    private final UserRepository userRepository;
    private final WikiFolderRepository wikiFolderRepository;
    private final PermissionService permissionService;
    private final NotificationService notificationService;
    private final PatentSettingRepository patentSettingRepository;
    private final com.blake.pmis.patent.service.PatentAdminService patentAdminService;
    private final ChangeLogService changeLogService;

    private static final Pattern MENTION_LIKE_MARKER = Pattern.compile(
            "(?i)@|class\\s*=\\s*([\"'])[^\"']*\\bmention\\b|data-type\\s*=\\s*([\"'])mention"
    );

    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("<[^>]+>");
    private static final Pattern WHITESPACE_PATTERN = Pattern.compile("\\s+");

    private static boolean looksLikeItContainsMentions(String html) {
        if (html == null || html.isBlank()) return false;
        return MENTION_LIKE_MARKER.matcher(html).find();
    }

    /**
     * Strips HTML tags and collapses whitespace to produce plain text for search indexing.
     */
    static String stripHtmlToText(String html) {
        if (html == null || html.isBlank()) return "";
        String stripped = HTML_TAG_PATTERN.matcher(html).replaceAll(" ");
        return WHITESPACE_PATTERN.matcher(stripped).replaceAll(" ").trim();
    }

    private static String snippet(String s, int max) {
        if (s == null) return "null";
        if (s.length() <= max) return s;
        return s.substring(0, max) + " ... [truncated, total " + s.length() + " chars]";
    }

    /**
     * Fires mention notifications after a page save.  Any failure during
     * notification creation is swallowed and logged — the page save MUST
     * succeed even if the notification pipeline is misbehaving.
     */
    private void afterSaveProduceMentions(WikiPage saved, User actor) {
        if (saved == null || actor == null) return;
        final Long pageId = saved.getId();
        final String contentHtml = saved.getContentHtml();
        final int contentLen = contentHtml == null ? -1 : contentHtml.length();
        try {
            final Set<Long> ids = MentionExtractor.extractUserIds(contentHtml);
            if (ids.isEmpty()) {
                if (looksLikeItContainsMentions(contentHtml)) {
                    log.warn(
                            "Page id={} saved with {} chars of content. HTML contains "
                          + "mention-like markup (@ or class='mention' or data-type='mention') "
                          + "but MentionExtractor extracted 0 user IDs — REGEX/RENDERER mismatch. "
                          + "Content snippet: {}",
                            pageId,
                            contentLen,
                            snippet(contentHtml, 500));
                } else if (log.isInfoEnabled()) {
                    log.info(
                            "Page id={} saved by actor id={} ({}): content.len={}, "
                          + "no mention markup detected (extracted ids empty)",
                            pageId, actor.getId(),
                            actor.getEmail() == null ? "?" : actor.getEmail().toLowerCase(Locale.ROOT),
                            contentLen);
                }
                return;
            }
            log.info(
                    "Page id={} saved by actor id={} ({}): content.len={}, "
                  + "extracted mention user IDs={} — calling notifyWikiMentions",
                    pageId,
                    actor.getId(),
                    actor.getEmail() == null ? "?" : actor.getEmail().toLowerCase(Locale.ROOT),
                    contentLen,
                    ids);

            final List<Notification> created =
                    notificationService.notifyWikiMentions(saved, ids, actor);

            log.info(
                    "notifyWikiMentions for page id={} completed: {} notification "
                  + "records persisted (actor={}, mentions={})",
                    pageId,
                    created == null ? 0 : created.size(),
                    actor.getId(),
                    ids);
        } catch (RuntimeException ex) {
            log.warn("Failed to produce mention notifications for page id={}: {}",
                    saved.getId(), ex.getMessage(), ex);
        }
    }

    @Transactional(readOnly = true)
    public List<WikiPageDTO> getAllWikiPages(Optional<Long> folderIdOpt, User currentUser) {
        List<WikiPage> pages;
        if (folderIdOpt.isPresent()) {
            Long folderId = folderIdOpt.get();
            pages = wikiPageRepository.findByFolderId(folderId).stream()
                    .filter(p -> hasViewAccess(p, currentUser))
                    .collect(Collectors.toList());
        } else {
            pages = wikiPageRepository.findAll().stream()
                    .filter(p -> hasViewAccess(p, currentUser))
                    .collect(Collectors.toList());
        }
        return pages.stream()
                .map(p -> convertToDTO(p, currentUser))
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public WikiPageDTO getWikiPageById(Long id, User currentUser) {
        WikiPage wikiPage = wikiPageRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Wiki page not found with id: " + id));
        if (!hasViewAccess(wikiPage, currentUser)) {
            throw new RuntimeException("Access denied to wiki page with id: " + id);
        }
        return convertToDTO(wikiPage, currentUser);
    }

    @Transactional(readOnly = true)
    public String getWikiPageHtml(Long id, User currentUser) {
        WikiPage wikiPage = wikiPageRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Wiki page not found with id: " + id));
        if (!hasViewAccess(wikiPage, currentUser)) {
            throw new RuntimeException("Access denied to wiki page with id: " + id);
        }
        return wikiPage.getContentHtml();
    }

    private void validateTitleUniqueGlobally(String title, Long excludePageId) {
        if (title == null) return;
        final String trimmed = title.trim();
        if (trimmed.isEmpty()) return;
        final long safePageId = excludePageId != null ? excludePageId : -1L;
        final List<WikiPage> conflictingPages = wikiPageRepository.findConflictingByTitleGlobally(trimmed, safePageId);
        final List<WikiFolder> conflictingFolders = wikiFolderRepository.findConflictingByNameGlobally(trimmed, -1L);
        if (!conflictingPages.isEmpty() || !conflictingFolders.isEmpty()) {
            String conflictType = conflictingPages.isEmpty() ? "folder" : conflictingFolders.isEmpty() ? "document" : "folder or document";
            throw new RuntimeException("Title '" + trimmed + "' is already in use by another " + conflictType + " in the wiki module. Names must be unique across all folders and documents.");
        }
    }

    @Transactional
    public WikiPageDTO createWikiPage(CreateWikiPageRequest request, User currentUser) {
        Long teamId = request.getTeamId();
        if (request.getFolderId() != null && teamId == null) {
            Optional<WikiFolder> folderOpt = wikiFolderRepository.findById(request.getFolderId());
            if (folderOpt.isPresent() && folderOpt.get().getTeamId() != null) {
                teamId = folderOpt.get().getTeamId();
            }
        }

        validateTitleUniqueGlobally(request.getTitle(), null);

        String contentText = stripHtmlToText(request.getContentHtml());

        WikiPage wikiPage = WikiPage.builder()
                .title(request.getTitle())
                .contentHtml(request.getContentHtml())
                .contentJson(request.getContentJson())
                .contentText(contentText)
                .parentPageId(request.getParentPageId())
                .folderId(request.getFolderId())
                .isPublished(request.getIsPublished() != null ? request.getIsPublished() : false)
                .teamId(teamId)
                .createdBy(currentUser.getId())
                .lastModifiedBy(currentUser.getId())
                .build();

        applyVisibility(wikiPage, request.getVisibility(), request.getTeamId(), currentUser);

        WikiPage savedWikiPage = wikiPageRepository.save(wikiPage);

        Long actorId = currentUser.getId();
        Long initialVersionId = null;
        if (savedWikiPage.getContentHtml() != null || savedWikiPage.getContentJson() != null) {
            initialVersionId = changeLogService.captureVersion(ChangeEntityType.WIKI_PAGE,
                    savedWikiPage.getId(), savedWikiPage.getContentHtml(), savedWikiPage.getContentJson(), actorId);
        }
        changeLogService.record(ChangeEntityType.WIKI_PAGE, savedWikiPage.getId(), ChangeAction.CREATE,
                null, null, savedWikiPage.getTitle(), null, savedWikiPage.getTitle(), initialVersionId, actorId);

        afterSaveProduceMentions(savedWikiPage, currentUser);
        return convertToDTO(savedWikiPage, currentUser);
    }

    @Transactional
    public WikiPageDTO updateWikiPage(Long id, UpdateWikiPageRequest request, User currentUser) {
        WikiPage wikiPage = wikiPageRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Wiki page not found with id: " + id));

        if (!hasEditAccess(wikiPage, currentUser)) {
            throw new RuntimeException("No edit access to wiki page with id: " + id);
        }

        String oldTitle = wikiPage.getTitle();
        String oldContentHtml = wikiPage.getContentHtml();
        String oldContentJson = wikiPage.getContentJson();
        Boolean oldPublished = wikiPage.getIsPublished();
        Long oldTeamId = wikiPage.getTeamId();
        Long oldFolderId = wikiPage.getFolderId();
        Long oldParentPageId = wikiPage.getParentPageId();
        WikiVisibility oldVisibility = wikiPage.getVisibility();

        // Patent special case: the linked guide page must stay PUBLIC
        // (HTTP 409 via GlobalExceptionHandler).
        if (isLinkedGuidePage(id) && request.getVisibility() != null
                && parseVisibility(request.getVisibility()) != WikiVisibility.PUBLIC) {
            throw new IllegalStateException(
                    "The patent writing guide must stay PUBLIC; visibility changes are not allowed");
        }

        if (request.getTitle() != null) {
            wikiPage.setTitle(request.getTitle());
        }
        if (request.getContentHtml() != null) {
            wikiPage.setContentHtml(request.getContentHtml());
            wikiPage.setContentText(stripHtmlToText(request.getContentHtml()));
        }
        if (request.getContentJson() != null) {
            wikiPage.setContentJson(request.getContentJson());
        }
        if (request.getParentPageId() != null) {
            wikiPage.setParentPageId(request.getParentPageId());
        }
        if (request.getFolderId() != null) {
            wikiPage.setFolderId(request.getFolderId());
            if (request.getTeamId() == null) {
                Optional<WikiFolder> folderOpt = wikiFolderRepository.findById(request.getFolderId());
                if (folderOpt.isPresent() && folderOpt.get().getTeamId() != null) {
                    wikiPage.setTeamId(folderOpt.get().getTeamId());
                }
            }
        }
        if (request.getIsPublished() != null) {
            wikiPage.setIsPublished(request.getIsPublished());
        }
        if (request.getTeamId() != null) {
            wikiPage.setTeamId(request.getTeamId());
        }

        applyVisibility(wikiPage, request.getVisibility(), request.getTeamId(), currentUser);

        wikiPage.setLastModifiedBy(currentUser.getId());

        if (request.getTitle() != null) {
            validateTitleUniqueGlobally(wikiPage.getTitle(), wikiPage.getId());
        }

        WikiPage savedWikiPage = wikiPageRepository.save(wikiPage);

        Long actorId = currentUser.getId();
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "title",
                oldTitle, wikiPage.getTitle(), actorId);
        if (!Objects.equals(oldContentHtml, wikiPage.getContentHtml())
                || !Objects.equals(oldContentJson, wikiPage.getContentJson())) {
            if (!changeLogService.hasVersion(ChangeEntityType.WIKI_PAGE, id)) {
                changeLogService.captureVersion(ChangeEntityType.WIKI_PAGE, id,
                        oldContentHtml, oldContentJson, actorId);
            }
            Long versionId = changeLogService.captureVersion(ChangeEntityType.WIKI_PAGE, id,
                    wikiPage.getContentHtml(), wikiPage.getContentJson(), actorId);
            String diff = TextDiffUtil.diffHtml(oldContentHtml, wikiPage.getContentHtml());
            changeLogService.record(ChangeEntityType.WIKI_PAGE, id, ChangeAction.UPDATE, "content",
                    null, null, null, diff, versionId, actorId);
        }
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "published",
                String.valueOf(oldPublished), String.valueOf(wikiPage.getIsPublished()), actorId);
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "teamId",
                oldTeamId == null ? null : String.valueOf(oldTeamId),
                wikiPage.getTeamId() == null ? null : String.valueOf(wikiPage.getTeamId()), actorId);
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "folderId",
                oldFolderId == null ? null : String.valueOf(oldFolderId),
                wikiPage.getFolderId() == null ? null : String.valueOf(wikiPage.getFolderId()),
                folderName(oldFolderId), folderName(wikiPage.getFolderId()), actorId);
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "parentPageId",
                oldParentPageId == null ? null : String.valueOf(oldParentPageId),
                wikiPage.getParentPageId() == null ? null : String.valueOf(wikiPage.getParentPageId()),
                pageTitle(oldParentPageId), pageTitle(wikiPage.getParentPageId()), actorId);
        changeLogService.recordField(ChangeEntityType.WIKI_PAGE, id, "visibility",
                oldVisibility == null ? null : oldVisibility.name(),
                wikiPage.getVisibility() == null ? null : wikiPage.getVisibility().name(), actorId);

        afterSaveProduceMentions(savedWikiPage, currentUser);
        return convertToDTO(savedWikiPage, currentUser);
    }

    private String folderName(Long folderId) {
        if (folderId == null) {
            return null;
        }
        return wikiFolderRepository.findById(folderId)
                .map(WikiFolder::getName)
                .orElse(String.valueOf(folderId));
    }

    private String pageTitle(Long pageId) {
        if (pageId == null) {
            return null;
        }
        return wikiPageRepository.findById(pageId)
                .map(WikiPage::getTitle)
                .orElse(String.valueOf(pageId));
    }

    @Transactional
    public WikiPageDTO publishWikiPage(Long id, User currentUser) {
        WikiPage wikiPage = wikiPageRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Wiki page not found with id: " + id));

        if (!hasEditAccess(wikiPage, currentUser)) {
            throw new RuntimeException("No edit access to wiki page with id: " + id);
        }

        final boolean wasPublished = Boolean.TRUE.equals(wikiPage.getIsPublished());
        wikiPage.setIsPublished(true);
        wikiPage.setLastModifiedBy(currentUser.getId());

        WikiPage savedWikiPage = wikiPageRepository.save(wikiPage);

        if (!wasPublished) {
            changeLogService.record(ChangeEntityType.WIKI_PAGE, id, ChangeAction.PUBLISH,
                    null, null, null, null, null, null, currentUser.getId());
        }

        // Even though the content hasn't changed in this call, publishing is the
        // moment recipients expect to be notified about @mentions.  For pages that
        // were saved as a draft (and thus already had mention extraction run) we
        // rely on the dedup logic in notifyWikiMentions to avoid double-sending.
        if (!wasPublished) {
            log.info(
                    "publishWikiPage: publishing page id={} for the first time (actor={} / {}) — "
                  + "running afterSaveProduceMentions to catch any draft-saved mentions.",
                    id,
                    currentUser.getId(),
                    currentUser.getEmail() == null ? "?" : currentUser.getEmail().toLowerCase(Locale.ROOT));
            afterSaveProduceMentions(savedWikiPage, currentUser);
        } else {
            log.debug(
                    "publishWikiPage: page id={} was already published, skipping re-extract",
                    id);
        }

        return convertToDTO(savedWikiPage, currentUser);
    }

    @Transactional
    public void deleteWikiPage(Long id, User currentUser) {
        WikiPage wikiPage = wikiPageRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Wiki page not found with id: " + id));
        if (!hasEditAccess(wikiPage, currentUser)) {
            throw new RuntimeException("No edit access to wiki page with id: " + id);
        }
        if (isLinkedGuidePage(id)) {
            // HTTP 409 via GlobalExceptionHandler.
            throw new IllegalStateException(
                    "This page is linked as the patent writing guide; unlink it in Patent Settings before deleting");
        }
        changeLogService.record(ChangeEntityType.WIKI_PAGE, id, ChangeAction.DELETE,
                null, null, wikiPage.getTitle(), null, wikiPage.getTitle(), null, currentUser.getId());
        wikiPageRepository.deleteById(id);
    }

    @Transactional(readOnly = true)
    public WikiSearchResponse searchWikiPages(String keyword, User currentUser) {
        if (keyword == null || keyword.isBlank()) {
            return WikiSearchResponse.builder()
                    .results(new ArrayList<>())
                    .totalCount(0)
                    .build();
        }

        String trimmedKeyword = keyword.trim();
        List<WikiPage> allMatching = wikiPageRepository.searchPublishedByKeyword(trimmedKeyword);

        // Filter by visibility access
        List<WikiPage> accessiblePages = allMatching.stream()
                .filter(page -> hasViewAccess(page, currentUser))
                .collect(Collectors.toList());

        // Build search results with snippets
        List<WikiSearchResponse.SearchResult> results = new ArrayList<>();
        int limit = 20;
        long totalCount = 0;

        for (WikiPage page : accessiblePages) {
            boolean titleMatch = page.getTitle().toLowerCase().contains(trimmedKeyword.toLowerCase());
            boolean contentMatch = page.getContentText() != null &&
                    page.getContentText().toLowerCase().contains(trimmedKeyword.toLowerCase());

            if (!titleMatch && !contentMatch) continue;

            totalCount++;
            if (results.size() >= limit) continue;

            String matchField = titleMatch ? "TITLE" : "CONTENT";
            int score = titleMatch ? 3 : 1;

            String snippet = "";
            if (contentMatch) {
                snippet = buildSnippet(page.getContentText(), trimmedKeyword);
            } else {
                snippet = page.getContentText() != null && !page.getContentText().isEmpty()
                        ? buildSnippet(page.getContentText(), trimmedKeyword)
                        : "(No content preview available)";
            }

            String updatedByName = "";
            if (page.getLastModifiedBy() != null) {
                updatedByName = userRepository.findById(page.getLastModifiedBy())
                        .map(User::getName)
                        .orElse("Unknown");
            }

            results.add(WikiSearchResponse.SearchResult.builder()
                    .id(page.getId())
                    .title(page.getTitle())
                    .snippet(snippet)
                    .matchField(matchField)
                    .score(score)
                    .updatedAt(page.getLastModifiedAt())
                    .updatedByName(updatedByName)
                    .canEdit(hasEditAccess(page, currentUser))
                    .build());
        }

        return WikiSearchResponse.builder()
                .results(results)
                .totalCount(totalCount)
                .build();
    }

    private String buildSnippet(String content, String keyword) {
        if (content == null || content.isBlank()) return "(No content preview)";
        if (keyword == null || keyword.isBlank()) {
            return content.length() > 120 ? content.substring(0, 120) + "..." : content;
        }

        int idx = content.toLowerCase().indexOf(keyword.toLowerCase());
        if (idx < 0) {
            return content.length() > 120 ? content.substring(0, 120) + "..." : content;
        }

        int contextLen = 50;
        int start = Math.max(0, idx - contextLen);
        int end = Math.min(content.length(), idx + keyword.length() + contextLen);

        String prefix = start > 0 ? "..." : "";
        String suffix = end < content.length() ? "..." : "";

        return prefix + content.substring(start, end) + suffix;
    }

    /**
     * Applies a document-level visibility to the page. TEAM additionally
     * requires a team id (explicit or inherited from the page/folder) and
     * membership of the current user in that team, mirroring the folder rules.
     */
    private void applyVisibility(WikiPage page, String visibility, Long explicitTeamId, User currentUser) {
        if (visibility == null) {
            return;
        }
        WikiVisibility newVisibility = parseVisibility(visibility);
        if (newVisibility == WikiVisibility.TEAM) {
            Long teamId = explicitTeamId != null ? explicitTeamId : page.getTeamId();
            if (teamId == null && page.getFolderId() != null) {
                teamId = wikiFolderRepository.findById(page.getFolderId())
                        .map(WikiFolder::getTeamId)
                        .orElse(null);
            }
            if (teamId == null) {
                throw new RuntimeException("Team ID is required for TEAM visibility");
            }
            if (!permissionService.isTeamMember(currentUser, teamId)
                    && !permissionService.isTeamOwner(currentUser, teamId)
                    && !permissionService.isAdmin(currentUser)) {
                throw new RuntimeException("Current user must be a member of the team for TEAM visibility");
            }
            page.setTeamId(teamId);
        }
        page.setVisibility(newVisibility);
    }

    private WikiVisibility parseVisibility(String s) {
        if (s == null || s.isEmpty()) {
            return WikiVisibility.PRIVATE;
        }
        try {
            return WikiVisibility.valueOf(s.toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new RuntimeException("Invalid visibility value: " + s);
        }
    }

    public boolean hasViewAccess(WikiPage page, User user) {
        if (page == null || user == null) {
            return false;
        }
        if (permissionService.isAdmin(user)) {
            return true;
        }

        // An explicitly set document visibility overrides the folder default.
        if (page.getVisibility() != null) {
            switch (page.getVisibility()) {
                case PUBLIC:
                    return true;
                case PRIVATE:
                    return Objects.equals(page.getCreatedBy(), user.getId());
                case TEAM:
                    if (page.getTeamId() == null) {
                        return Objects.equals(page.getCreatedBy(), user.getId());
                    }
                    return permissionService.isTeamMember(user, page.getTeamId())
                            || permissionService.isTeamOwner(user, page.getTeamId())
                            || Objects.equals(page.getCreatedBy(), user.getId());
            }
        }

        if (page.getFolderId() != null) {
            Optional<WikiFolder> folderOpt = wikiFolderRepository.findById(page.getFolderId());
            if (folderOpt.isPresent()) {
                WikiFolder folder = folderOpt.get();
                WikiVisibility visibility = folder.getVisibility() != null ? folder.getVisibility() : WikiVisibility.PRIVATE;
                switch (visibility) {
                    case PUBLIC:
                        return true;
                    case PRIVATE:
                        return Objects.equals(folder.getCreatedBy(), user.getId())
                                || Objects.equals(page.getCreatedBy(), user.getId());
                    case TEAM:
                        if (folder.getTeamId() != null) {
                            return permissionService.isTeamMember(user, folder.getTeamId())
                                    || permissionService.isTeamOwner(user, folder.getTeamId())
                                    || Objects.equals(page.getCreatedBy(), user.getId());
                        }
                        return Objects.equals(page.getCreatedBy(), user.getId());
                    default:
                        return false;
                }
            }
        }

        if (Objects.equals(page.getCreatedBy(), user.getId())) {
            return true;
        }
        if (page.getTeamId() == null) {
            return true;
        }
        return permissionService.isTeamMember(user, page.getTeamId())
                || permissionService.isTeamOwner(user, page.getTeamId());
    }

    public boolean hasEditAccess(WikiPage page, User user) {
        if (page == null || user == null) {
            return false;
        }
        if (permissionService.isAdmin(user)) {
            return true;
        }

        // Patent special case: the linked "patent writing guide" page is
        // editable by any patent admin (module-level), not just its creator.
        if (isLinkedGuidePage(page.getId()) && patentAdminService.isPatentAdmin(user)) {
            return true;
        }

        if (page.getFolderId() != null) {
            Optional<WikiFolder> folderOpt = wikiFolderRepository.findById(page.getFolderId());
            if (folderOpt.isPresent()) {
                WikiFolder folder = folderOpt.get();
                if (Objects.equals(folder.getCreatedBy(), user.getId())) {
                    return true;
                }
                WikiVisibility visibility = folder.getVisibility() != null ? folder.getVisibility() : WikiVisibility.PRIVATE;
                if (visibility == WikiVisibility.TEAM && folder.getTeamId() != null) {
                    if (permissionService.isTeamOwner(user, folder.getTeamId())) {
                        return true;
                    }
                }
            }
        }

        if (Objects.equals(page.getCreatedBy(), user.getId())) {
            return true;
        }
        if (page.getTeamId() != null && permissionService.isTeamOwner(user, page.getTeamId())) {
            return true;
        }
        return false;
    }

    /**
     * Patent special case: the linked "patent writing guide" page cannot be
     * deleted; unlink it in Patent Settings first (HTTP 409).
     */
    private boolean isLinkedGuidePage(Long pageId) {
        if (pageId == null) {
            return false;
        }
        return patentSettingRepository.findById(1L)
                .map(setting -> pageId.equals(setting.getGuidePageId()))
                .orElse(false);
    }

    private WikiPageDTO convertToDTO(WikiPage wikiPage, User currentUser) {
        WikiPageDTO.WikiPageDTOBuilder builder = WikiPageDTO.builder()
                .id(wikiPage.getId())
                .title(wikiPage.getTitle())
                .contentHtml(wikiPage.getContentHtml())
                .contentJson(wikiPage.getContentJson())
                .parentPageId(wikiPage.getParentPageId())
                .folderId(wikiPage.getFolderId())
                .isPublished(wikiPage.getIsPublished())
                .teamId(wikiPage.getTeamId())
                .createdBy(wikiPage.getCreatedBy())
                .lastModifiedBy(wikiPage.getLastModifiedBy())
                .lastModifiedAt(wikiPage.getLastModifiedAt());

        if (wikiPage.getCreatedBy() != null) {
            userRepository.findById(wikiPage.getCreatedBy())
                    .ifPresent(user -> builder.createdByName(user.getName()));
        }

        // Derive visibility for the wiki list filters: an explicitly set
        // document visibility wins; otherwise pages inherit folder visibility.
        if (wikiPage.getVisibility() != null) {
            builder.visibility(wikiPage.getVisibility().name());
        } else if (wikiPage.getFolderId() != null) {
            wikiFolderRepository.findById(wikiPage.getFolderId())
                    .ifPresent(folder -> builder.visibility(
                            (folder.getVisibility() != null ? folder.getVisibility() : WikiVisibility.PRIVATE).name()));
        } else {
            // No folder: treat team pages as TEAM, personal pages as PRIVATE
            builder.visibility(wikiPage.getTeamId() != null ? WikiVisibility.TEAM.name() : WikiVisibility.PRIVATE.name());
        }

        if (wikiPage.getLastModifiedBy() != null) {
            userRepository.findById(wikiPage.getLastModifiedBy())
                    .ifPresent(user -> builder.lastModifiedByName(user.getName()));
        }

        // Per-request edit permission flag so the UI can hide edit entries.
        builder.canEdit(hasEditAccess(wikiPage, currentUser));

        return builder.build();
    }
}
