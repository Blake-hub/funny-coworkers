package com.blake.pmis.service;

import com.blake.pmis.dto.IssueCommentDTO;
import com.blake.pmis.dto.IssueFollowStatusDTO;
import com.blake.pmis.entity.IssueComment;
import com.blake.pmis.entity.IssueFollower;
import com.blake.pmis.entity.IssueMention;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.entity.enumeration.Role;
import com.blake.pmis.repository.IssueCommentRepository;
import com.blake.pmis.repository.IssueFollowerRepository;
import com.blake.pmis.repository.IssueMentionRepository;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.UserRepository;
import com.blake.pmis.util.MentionExtractor;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Issue comments, followers and normalized @mentions. All user identities come
 * from the authenticated principal, never from request payloads.
 */
@Service
@RequiredArgsConstructor
public class IssueEngagementService {

    private final IssueRepository issueRepository;
    private final IssueCommentRepository issueCommentRepository;
    private final IssueFollowerRepository issueFollowerRepository;
    private final IssueMentionRepository issueMentionRepository;
    private final UserRepository userRepository;
    private final ChangeLogService changeLogService;

    private static final int COMMENT_SNIPPET_LENGTH = 200;

    @Transactional(readOnly = true)
    public List<IssueCommentDTO> getComments(Long issueId) {
        requireIssue(issueId);
        List<IssueComment> comments = issueCommentRepository.findByIssueIdOrderByCreatedAtAsc(issueId);
        return comments.stream().map(this::toCommentDTO).collect(Collectors.toList());
    }

    @Transactional
    public IssueCommentDTO addComment(Long issueId, String content, User author) {
        if (author == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        if (!hasVisibleContent(content)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Comment content is required");
        }

        IssueComment comment = issueCommentRepository.save(IssueComment.builder()
                .issueId(issueId)
                .userId(author.getId())
                .content(content)
                .build());
        storeMentions(issueId, comment.getId(), content);
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.CREATE, "comment",
                null, null, null, snippet(content), null, author.getId());
        return toCommentDTO(comment);
    }

    @Transactional
    public IssueCommentDTO updateComment(Long issueId, Long commentId, String content, User editor) {
        if (editor == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        IssueComment comment = requireOwnedComment(issueId, commentId, editor);
        if (!hasVisibleContent(content)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Comment content is required");
        }
        String previousContent = comment.getContent();
        comment.setContent(content);
        IssueComment saved = issueCommentRepository.save(comment);
        issueMentionRepository.deleteByCommentId(commentId);
        storeMentions(issueId, commentId, content);
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.UPDATE, "comment",
                null, null, snippet(previousContent), snippet(content), null, editor.getId());
        return toCommentDTO(saved);
    }

    @Transactional
    public void deleteComment(Long issueId, Long commentId, User actor) {
        if (actor == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        IssueComment comment = requireOwnedComment(issueId, commentId, actor);
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.DELETE, "comment",
                null, null, snippet(comment.getContent()), null, null, actor.getId());
        issueMentionRepository.deleteByCommentId(commentId);
        issueCommentRepository.delete(comment);
    }

    @Transactional(readOnly = true)
    public IssueFollowStatusDTO getFollowStatus(Long issueId, Long userId) {
        requireIssue(issueId);
        return buildStatus(issueId, userId);
    }

    @Transactional
    public IssueFollowStatusDTO follow(Long issueId, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        if (!issueFollowerRepository.existsByIssueIdAndUserId(issueId, user.getId())) {
            issueFollowerRepository.save(IssueFollower.builder()
                    .issueId(issueId)
                    .userId(user.getId())
                    .build());
        }
        return buildStatus(issueId, user.getId());
    }

    @Transactional
    public IssueFollowStatusDTO unfollow(Long issueId, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        issueFollowerRepository.findByIssueIdAndUserId(issueId, user.getId())
                .ifPresent(issueFollowerRepository::delete);
        return buildStatus(issueId, user.getId());
    }

    /**
     * Rebuilds the DESCRIPTION mention rows for an issue from its stored HTML.
     * Called whenever the description is created or updated.
     */
    @Transactional
    public void syncDescriptionMentions(Long issueId, String html) {
        issueMentionRepository.deleteByIssueIdAndSource(issueId, IssueMention.SOURCE_DESCRIPTION);
        for (Long userId : existingUserIds(MentionExtractor.extractUserIds(html))) {
            issueMentionRepository.save(IssueMention.builder()
                    .issueId(issueId)
                    .userId(userId)
                    .source(IssueMention.SOURCE_DESCRIPTION)
                    .build());
        }
    }

    /** Idempotent auto-follow used for creators and assignees. */
    @Transactional
    public void autoFollow(Long issueId, Long userId) {
        if (issueId == null || userId == null) {
            return;
        }
        if (!userRepository.existsById(userId)) {
            return;
        }
        if (!issueFollowerRepository.existsByIssueIdAndUserId(issueId, userId)) {
            issueFollowerRepository.save(IssueFollower.builder()
                    .issueId(issueId)
                    .userId(userId)
                    .build());
        }
    }

    private void storeMentions(Long issueId, Long commentId, String html) {
        for (Long userId : existingUserIds(MentionExtractor.extractUserIds(html))) {
            issueMentionRepository.save(IssueMention.builder()
                    .issueId(issueId)
                    .userId(userId)
                    .source(IssueMention.SOURCE_COMMENT)
                    .commentId(commentId)
                    .build());
        }
    }

    private List<Long> existingUserIds(Set<Long> candidateIds) {
        List<Long> result = new ArrayList<>();
        for (Long id : candidateIds) {
            if (id != null && userRepository.existsById(id)) {
                result.add(id);
            }
        }
        return result;
    }

    private IssueCommentDTO toCommentDTO(IssueComment comment) {
        List<Long> mentionIds = issueMentionRepository.findByCommentId(comment.getId()).stream()
                .map(IssueMention::getUserId)
                .distinct()
                .collect(Collectors.toList());
        String userName = userRepository.findById(comment.getUserId())
                .map(User::getName)
                .orElse(null);
        return IssueCommentDTO.builder()
                .id(comment.getId())
                .issueId(comment.getIssueId())
                .userId(comment.getUserId())
                .userName(userName)
                .content(comment.getContent())
                .mentionIds(mentionIds)
                .createdAt(comment.getCreatedAt())
                .build();
    }

    private IssueFollowStatusDTO buildStatus(Long issueId, Long userId) {
        boolean following = userId != null && issueFollowerRepository.existsByIssueIdAndUserId(issueId, userId);
        return IssueFollowStatusDTO.builder()
                .following(following)
                .followerCount(issueFollowerRepository.countByIssueId(issueId))
                .build();
    }

    private void requireIssue(Long issueId) {
        if (issueId == null || !issueRepository.existsById(issueId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue not found with id: " + issueId);
        }
    }

    private IssueComment requireOwnedComment(Long issueId, Long commentId, User actor) {
        requireIssue(issueId);
        IssueComment comment = issueCommentRepository.findById(commentId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Comment not found with id: " + commentId));
        if (!Objects.equals(comment.getIssueId(), issueId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Comment not found with id: " + commentId);
        }
        boolean isAuthor = Objects.equals(comment.getUserId(), actor.getId());
        boolean isAdmin = actor.getRole() == Role.ADMIN;
        if (!isAuthor && !isAdmin) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the author can modify this comment");
        }
        return comment;
    }

    private boolean hasVisibleContent(String html) {
        if (html == null) {
            return false;
        }
        return !htmlToPlainText(html).isEmpty();
    }

    private String snippet(String html) {
        if (html == null) {
            return null;
        }
        String plain = htmlToPlainText(html);
        return plain.length() <= COMMENT_SNIPPET_LENGTH
                ? plain
                : plain.substring(0, COMMENT_SNIPPET_LENGTH) + "…";
    }

    private String htmlToPlainText(String html) {
        return html.replaceAll("<[^>]+>", " ")
                .replace("&nbsp;", " ")
                .replace('\u00a0', ' ')
                .trim();
    }
}
