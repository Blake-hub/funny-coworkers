package com.blake.pmis.controller;

import com.blake.pmis.dto.ContentVersionDTO;
import com.blake.pmis.dto.HistoryPageDTO;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.ProjectRepository;
import com.blake.pmis.service.ChangeLogService;
import com.blake.pmis.service.WikiPageService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;

@RestController
@RequestMapping("/api/history")
@RequiredArgsConstructor
@Tag(name = "History", description = "Unified change history of issues, projects and wiki pages")
public class ChangeHistoryController {

    private final ChangeLogService changeLogService;
    private final IssueRepository issueRepository;
    private final ProjectRepository projectRepository;
    private final WikiPageService wikiPageService;

    @GetMapping("/{entityType}/{entityId}")
    @Operation(summary = "List the change history of an entity (newest first, cursor paginated)")
    public ResponseEntity<HistoryPageDTO> getHistory(
            @PathVariable String entityType,
            @PathVariable Long entityId,
            @RequestParam(required = false) Long cursor,
            @RequestParam(required = false) Integer size) {
        ChangeEntityType type = parseEntityType(entityType);
        assertEntityVisible(type, entityId);
        return ResponseEntity.ok(changeLogService.getHistory(type, entityId, cursor, size));
    }

    @GetMapping("/versions/{versionId}")
    @Operation(summary = "Read a historical content snapshot")
    public ResponseEntity<ContentVersionDTO> getVersion(@PathVariable Long versionId) {
        return ResponseEntity.ok(changeLogService.getVersion(versionId));
    }

    private ChangeEntityType parseEntityType(String raw) {
        try {
            return ChangeEntityType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported entity type: " + raw);
        }
    }

    private void assertEntityVisible(ChangeEntityType type, Long entityId) {
        boolean exists = switch (type) {
            case ISSUE -> issueRepository.existsById(entityId);
            case PROJECT -> projectRepository.existsById(entityId);
            case WIKI_PAGE -> wikiPageVisible(entityId);
        };
        if (!exists) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Entity not found: " + type + "/" + entityId);
        }
    }

    /**
     * Reuses the wiki page access rules (visibility + team scope).
     */
    private boolean wikiPageVisible(Long pageId) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        Object principal = authentication == null ? null : authentication.getPrincipal();
        User currentUser = principal instanceof User ? (User) principal : null;
        wikiPageService.getWikiPageById(pageId, currentUser);
        return true;
    }
}
