package com.blake.pmis.service;

import com.blake.pmis.dto.ChangeLogDTO;
import com.blake.pmis.dto.ContentVersionDTO;
import com.blake.pmis.dto.HistoryPageDTO;
import com.blake.pmis.entity.ChangeLog;
import com.blake.pmis.entity.ContentVersion;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.repository.ChangeLogRepository;
import com.blake.pmis.repository.ContentVersionRepository;
import com.blake.pmis.repository.UserRepository;
import com.blake.pmis.util.TextDiffUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Writes and reads the unified change history of issues, projects and wiki
 * pages. Callers invoke the recorder explicitly inside their own transaction so
 * the history entry is committed together with the business change.
 */
@Service
@RequiredArgsConstructor
public class ChangeLogService {

    /** Snapshot count kept per entity; older snapshots are deleted. */
    public static final int MAX_VERSIONS_PER_ENTITY = 20;
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int MAX_STORED_TEXT = 4000;

    private final ChangeLogRepository changeLogRepository;
    private final ContentVersionRepository contentVersionRepository;
    private final UserRepository userRepository;

    public void record(ChangeEntityType type,
                       Long entityId,
                       ChangeAction action,
                       String fieldName,
                       String oldValue,
                       String newValue,
                       String oldDisplay,
                       String newDisplay,
                       Long versionId,
                       Long userId) {
        changeLogRepository.save(ChangeLog.builder()
                .entityType(type.name())
                .entityId(entityId)
                .action(action.name())
                .fieldName(fieldName)
                .oldValue(truncate(oldValue))
                .newValue(truncate(newValue))
                .oldDisplay(truncate(oldDisplay))
                .newDisplay(truncate(newDisplay))
                .versionId(versionId)
                .changedBy(userId)
                .build());
    }

    /**
     * Records a field update. Nothing is written when the value did not change.
     * Display values default to the raw values.
     */
    public void recordField(ChangeEntityType type, Long entityId, String fieldName,
                            String oldValue, String newValue, Long userId) {
        recordField(type, entityId, fieldName, oldValue, newValue, oldValue, newValue, null, userId);
    }

    public void recordField(ChangeEntityType type, Long entityId, String fieldName,
                            String oldValue, String newValue,
                            String oldDisplay, String newDisplay, Long userId) {
        recordField(type, entityId, fieldName, oldValue, newValue, oldDisplay, newDisplay, null, userId);
    }

    public void recordField(ChangeEntityType type, Long entityId, String fieldName,
                            String oldValue, String newValue,
                            String oldDisplay, String newDisplay,
                            Long versionId, Long userId) {
        if (Objects.equals(oldValue, newValue)) {
            return;
        }
        record(type, entityId, ChangeAction.UPDATE, fieldName,
                oldValue, newValue, oldDisplay, newDisplay, versionId, userId);
    }

    /**
     * Records a lifecycle action such as CREATE, DELETE or PUBLISH. The summary
     * is stored as the new value so the UI can render a description of the event.
     */
    public void recordAction(ChangeEntityType type, Long entityId, ChangeAction action,
                             String summary, Long userId) {
        record(type, entityId, action, null, null, summary, null, summary, null, userId);
    }

    /**
     * True when the entity already has at least one content snapshot.
     */
    @Transactional(readOnly = true)
    public boolean hasVersion(ChangeEntityType type, Long entityId) {
        return contentVersionRepository
                .findFirstByEntityTypeAndEntityIdOrderByIdDesc(type.name(), entityId)
                .isPresent();
    }

    /**
     * Stores a snapshot of the entity's large text content when it differs from
     * the newest snapshot. Returns the version id, or null when unchanged.
     */
    @Transactional
    public Long captureVersion(ChangeEntityType type, Long entityId,
                               String contentHtml, String contentJson, Long userId) {
        String entityType = type.name();
        String checksum = checksum(contentHtml, contentJson);
        Optional<ContentVersion> latest = contentVersionRepository
                .findFirstByEntityTypeAndEntityIdOrderByIdDesc(entityType, entityId);
        if (latest.isPresent() && checksum.equals(latest.get().getChecksum())) {
            return null;
        }

        ContentVersion saved = contentVersionRepository.save(ContentVersion.builder()
                .entityType(entityType)
                .entityId(entityId)
                .contentHtml(contentHtml)
                .contentJson(contentJson)
                .checksum(checksum)
                .createdBy(userId)
                .build());

        contentVersionRepository.deleteOlderThan(entityType, entityId, MAX_VERSIONS_PER_ENTITY);
        return saved.getId();
    }

    @Transactional(readOnly = true)
    public HistoryPageDTO getHistory(ChangeEntityType type, Long entityId, Long cursor, Integer size) {
        int limit = size == null ? DEFAULT_PAGE_SIZE : Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        Pageable pageable = PageRequest.of(0, limit + 1);
        String entityType = type.name();

        List<ChangeLog> rows = cursor == null
                ? changeLogRepository.findByEntityTypeAndEntityIdOrderByIdDesc(entityType, entityId, pageable)
                : changeLogRepository.findByEntityTypeAndEntityIdAndIdLessThanOrderByIdDesc(
                        entityType, entityId, cursor, pageable);

        boolean hasMore = rows.size() > limit;
        List<ChangeLog> pageRows = hasMore ? new ArrayList<>(rows.subList(0, limit)) : rows;
        Long nextCursor = hasMore && !pageRows.isEmpty()
                ? pageRows.get(pageRows.size() - 1).getId()
                : null;

        Map<Long, String> userNames = loadUserNames(pageRows);
        List<ChangeLogDTO> items = pageRows.stream()
                .map(row -> toDTO(row, userNames))
                .collect(Collectors.toList());
        items.forEach(this::fillContentDiff);

        return HistoryPageDTO.builder()
                .items(items)
                .nextCursor(nextCursor)
                .hasMore(hasMore)
                .build();
    }

    @Transactional(readOnly = true)
    public ContentVersionDTO getVersion(Long versionId) {
        ContentVersion version = contentVersionRepository.findById(versionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Content version not found with id: " + versionId));
        return ContentVersionDTO.builder()
                .id(version.getId())
                .entityType(version.getEntityType())
                .entityId(version.getEntityId())
                .contentHtml(version.getContentHtml())
                .contentJson(version.getContentJson())
                .createdBy(version.getCreatedBy())
                .createdByName(version.getCreatedBy() == null ? null
                        : userRepository.findById(version.getCreatedBy())
                                .map(User::getName).orElse(null))
                .createdAt(version.getCreatedAt())
                .build();
    }

    private Map<Long, String> loadUserNames(List<ChangeLog> rows) {
        List<Long> userIds = rows.stream()
                .map(ChangeLog::getChangedBy)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(User::getId, user -> user.getName() == null ? "" : user.getName()));
    }

    /**
     * Older description/content entries were recorded without a stored diff.
     * Their snapshots still exist, so the inline diff is rebuilt on read by
     * comparing the entry snapshot with the snapshot right before it.
     */
    private void fillContentDiff(ChangeLogDTO entry) {
        if (entry.getNewDisplay() != null
                || entry.getVersionId() == null
                || !"UPDATE".equals(entry.getAction())) {
            return;
        }
        String field = entry.getFieldName();
        if (!"description".equals(field) && !"content".equals(field)) {
            return;
        }
        contentVersionRepository.findById(entry.getVersionId()).ifPresent(current ->
                contentVersionRepository
                        .findFirstByEntityTypeAndEntityIdAndIdLessThanOrderByIdDesc(
                                entry.getEntityType(), entry.getEntityId(), entry.getVersionId())
                        .ifPresent(previous -> entry.setNewDisplay(
                                TextDiffUtil.diffHtml(previous.getContentHtml(), current.getContentHtml()))));
    }

    private ChangeLogDTO toDTO(ChangeLog row, Map<Long, String> userNames) {
        return ChangeLogDTO.builder()
                .id(row.getId())
                .entityType(row.getEntityType())
                .entityId(row.getEntityId())
                .action(row.getAction())
                .fieldName(row.getFieldName())
                .oldValue(row.getOldValue())
                .newValue(row.getNewValue())
                .oldDisplay(row.getOldDisplay())
                .newDisplay(row.getNewDisplay())
                .versionId(row.getVersionId())
                .userId(row.getChangedBy())
                .userName(row.getChangedBy() == null ? null : userNames.get(row.getChangedBy()))
                .changedAt(row.getChangedAt())
                .build();
    }

    private static String truncate(String value) {
        if (value == null || value.length() <= MAX_STORED_TEXT) {
            return value;
        }
        return value.substring(0, MAX_STORED_TEXT);
    }

    private static String checksum(String contentHtml, String contentJson) {
        String source = (contentHtml == null ? "" : contentHtml)
                + '\u0000'
                + (contentJson == null ? "" : contentJson);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(source.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }
}
