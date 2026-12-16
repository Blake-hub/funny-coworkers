package com.blake.pmis.controller;

import com.blake.pmis.dto.CreateIssueCommentRequest;
import com.blake.pmis.dto.CreateIssueDTO;
import com.blake.pmis.dto.CreateIssueLinkRequest;
import com.blake.pmis.dto.IssueAttachmentDTO;
import com.blake.pmis.dto.IssueCommentDTO;
import com.blake.pmis.dto.IssueChangeLogDTO;
import com.blake.pmis.dto.IssueDTO;
import com.blake.pmis.dto.IssueFollowStatusDTO;
import com.blake.pmis.dto.IssueKeyResolutionDTO;
import com.blake.pmis.dto.IssueLinkDTO;
import com.blake.pmis.dto.IssueReactionDTO;
import com.blake.pmis.dto.LabelDTO;
import com.blake.pmis.dto.UpdateIssueDTO;
import com.blake.pmis.entity.User;
import com.blake.pmis.service.IssueAttachmentService;
import com.blake.pmis.service.IssueEngagementService;
import com.blake.pmis.service.IssueLinkService;
import com.blake.pmis.service.IssueReactionService;
import com.blake.pmis.service.IssueService;
import com.blake.pmis.service.LabelService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/issues")
@RequiredArgsConstructor
@Tag(name = "Issues", description = "Issue Management APIs")
public class IssueController {

    private final IssueService issueService;
    private final IssueEngagementService issueEngagementService;
    private final IssueAttachmentService issueAttachmentService;
    private final IssueLinkService issueLinkService;
    private final IssueReactionService issueReactionService;
    private final LabelService labelService;

    private User getCurrentUser() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            return null;
        }
        Object principal = authentication.getPrincipal();
        return principal instanceof User ? (User) principal : null;
    }

    @GetMapping
    @Operation(summary = "Get issues by scope (mine/team/all) or by project/team filter")
    public ResponseEntity<List<IssueDTO>> getIssues(
            @RequestParam(required = false) Long projectId,
            @RequestParam(required = false) Long teamId,
            @RequestParam(required = false) String scope) {
        if ("mine".equalsIgnoreCase(scope)) {
            User currentUser = getCurrentUser();
            if (currentUser == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
            }
            return ResponseEntity.ok(issueService.getMyIssues(currentUser.getId()));
        }
        if ("team".equalsIgnoreCase(scope)) {
            if (teamId == null) {
                return ResponseEntity.badRequest().build();
            }
            return ResponseEntity.ok(issueService.getIssuesByTeam(teamId));
        }
        if ("all".equalsIgnoreCase(scope)) {
            return ResponseEntity.ok(issueService.getIssuesByProject(null));
        }
        if (teamId != null) {
            return ResponseEntity.ok(issueService.getIssuesByTeam(teamId));
        }
        return ResponseEntity.ok(issueService.getIssuesByProject(projectId));
    }

    @GetMapping("/user/{userId}")
    @Operation(summary = "Get issues for a specific user (filtered by team membership)")
    public ResponseEntity<List<IssueDTO>> getIssuesForUser(@PathVariable Long userId) {
        return ResponseEntity.ok(issueService.getIssuesForUser(userId));
    }

    @GetMapping("/resolve/{identifier}/{number}")
    @Operation(summary = "Resolve a human-readable issue key to the current issue")
    public ResponseEntity<IssueKeyResolutionDTO> resolveIssueKey(
            @PathVariable String identifier,
            @PathVariable Integer number) {
        return ResponseEntity.ok(issueService.resolveIssueKey(identifier, number));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get a single issue by ID")
    public ResponseEntity<IssueDTO> getIssue(@PathVariable Long id) {
        return ResponseEntity.ok(issueService.getIssue(id));
    }

    @PostMapping
    @Operation(summary = "Create a new issue")
    public ResponseEntity<IssueDTO> createIssue(@Valid @RequestBody CreateIssueDTO dto) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueService.createIssue(dto, currentUser));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update an issue")
    public ResponseEntity<IssueDTO> updateIssue(
            @PathVariable Long id,
            @Valid @RequestBody UpdateIssueDTO dto) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueService.updateIssue(id, dto, currentUser));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete an issue")
    public ResponseEntity<Void> deleteIssue(@PathVariable Long id) {
        issueService.deleteIssue(id);
        return ResponseEntity.ok().build();
    }

    @PutMapping("/{id}/status")
    @Operation(summary = "Update issue status (for drag and drop)")
    public ResponseEntity<IssueDTO> updateIssueStatus(
            @PathVariable Long id,
            @RequestBody Map<String, Object> request) {
        Integer statusId = (Integer) request.get("statusId");
        Integer sortOrder = request.get("sortOrder") != null
            ? ((Number) request.get("sortOrder")).intValue()
            : null;
        return ResponseEntity.ok(issueService.updateIssueStatus(id, statusId, sortOrder));
    }

    @PutMapping("/{id}/order")
    @Operation(summary = "Update issue sort order (for reordering within status)")
    public ResponseEntity<IssueDTO> updateIssueOrder(
            @PathVariable Long id,
            @RequestBody Map<String, Integer> request) {
        Integer sortOrder = request.get("sortOrder");
        return ResponseEntity.ok(issueService.updateIssueSortOrder(id, sortOrder));
    }

    @GetMapping("/{id}/comments")
    @Operation(summary = "List comments of an issue")
    public ResponseEntity<List<IssueCommentDTO>> getComments(@PathVariable Long id) {
        return ResponseEntity.ok(issueEngagementService.getComments(id));
    }

    @PostMapping("/{id}/comments")
    @Operation(summary = "Add a comment to an issue (author from authentication)")
    public ResponseEntity<IssueCommentDTO> addComment(
            @PathVariable Long id,
            @Valid @RequestBody CreateIssueCommentRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(issueEngagementService.addComment(id, request.getContent(), currentUser));
    }

    @PutMapping("/{id}/comments/{commentId}")
    @Operation(summary = "Edit a comment (author or administrator)")
    public ResponseEntity<IssueCommentDTO> updateComment(
            @PathVariable Long id,
            @PathVariable Long commentId,
            @Valid @RequestBody CreateIssueCommentRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(
                issueEngagementService.updateComment(id, commentId, request.getContent(), currentUser));
    }

    @DeleteMapping("/{id}/comments/{commentId}")
    @Operation(summary = "Delete a comment (author or administrator)")
    public ResponseEntity<Void> deleteComment(@PathVariable Long id, @PathVariable Long commentId) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        issueEngagementService.deleteComment(id, commentId, currentUser);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/follow")
    @Operation(summary = "Get the current user's follow status for an issue")
    public ResponseEntity<IssueFollowStatusDTO> getFollowStatus(@PathVariable Long id) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueEngagementService.getFollowStatus(id, currentUser.getId()));
    }

    @PostMapping("/{id}/follow")
    @Operation(summary = "Follow an issue")
    public ResponseEntity<IssueFollowStatusDTO> followIssue(@PathVariable Long id) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueEngagementService.follow(id, currentUser));
    }

    @DeleteMapping("/{id}/follow")
    @Operation(summary = "Unfollow an issue")
    public ResponseEntity<IssueFollowStatusDTO> unfollowIssue(@PathVariable Long id) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueEngagementService.unfollow(id, currentUser));
    }

    @GetMapping("/{id}/labels")
    @Operation(summary = "List labels attached to an issue")
    public ResponseEntity<List<LabelDTO>> getIssueLabels(@PathVariable Long id) {
        return ResponseEntity.ok(labelService.getLabelsForIssue(id));
    }

    @PostMapping("/{id}/labels/{labelId}")
    @Operation(summary = "Attach a label to an issue")
    public ResponseEntity<Void> addIssueLabel(@PathVariable Long id, @PathVariable Long labelId) {
        labelService.assignLabelToIssue(id, labelId);
        return ResponseEntity.status(HttpStatus.CREATED).build();
    }

    @DeleteMapping("/{id}/labels/{labelId}")
    @Operation(summary = "Detach a label from an issue")
    public ResponseEntity<Void> removeIssueLabel(@PathVariable Long id, @PathVariable Long labelId) {
        labelService.removeLabelFromIssue(id, labelId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/changes")
    @Operation(summary = "List the change history of an issue")
    public ResponseEntity<List<IssueChangeLogDTO>> getIssueChanges(@PathVariable Long id) {
        return ResponseEntity.ok(issueService.getChangeLogs(id));
    }

    @GetMapping("/{id}/attachments")
    @Operation(summary = "List attachments of an issue")    public ResponseEntity<List<IssueAttachmentDTO>> getAttachments(@PathVariable Long id) {
        return ResponseEntity.ok(issueAttachmentService.getAttachments(id));
    }

    @PostMapping("/{id}/attachments")
    @Operation(summary = "Upload an attachment to an issue")
    public ResponseEntity<IssueAttachmentDTO> uploadAttachment(
            @PathVariable Long id,
            @RequestParam("file") MultipartFile file) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(issueAttachmentService.upload(id, currentUser, file));
    }

    @DeleteMapping("/{id}/attachments/{attachmentId}")
    @Operation(summary = "Delete an attachment (uploader or administrator)")
    public ResponseEntity<Void> deleteAttachment(
            @PathVariable Long id,
            @PathVariable Long attachmentId) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        issueAttachmentService.delete(id, attachmentId, currentUser);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/attachments/{attachmentId}/download")
    @Operation(summary = "Download an attachment")
    public ResponseEntity<Resource> downloadAttachment(
            @PathVariable Long id,
            @PathVariable Long attachmentId) {
        IssueAttachmentService.AttachmentFile file =
                issueAttachmentService.loadAttachmentFile(id, attachmentId);
        try {
            Resource resource = new UrlResource(file.path().toUri());
            String encodedName = URLEncoder.encode(file.fileName(), StandardCharsets.UTF_8)
                    .replace("+", "%20");
            MediaType mediaType;
            try {
                mediaType = MediaType.parseMediaType(file.contentType());
            } catch (Exception e) {
                mediaType = MediaType.APPLICATION_OCTET_STREAM;
            }
            return ResponseEntity.ok()
                    .contentType(mediaType)
                    .header(HttpHeaders.CONTENT_DISPOSITION,
                            "attachment; filename*=UTF-8''" + encodedName)
                    .body(resource);
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).build();
        }
    }

    @GetMapping("/{id}/links")
    @Operation(summary = "List links (relations) of an issue")
    public ResponseEntity<List<IssueLinkDTO>> getIssueLinks(@PathVariable Long id) {
        return ResponseEntity.ok(issueLinkService.getLinks(id));
    }

    @PostMapping("/{id}/links")
    @Operation(summary = "Create a relation from this issue to another issue")
    public ResponseEntity<IssueLinkDTO> createIssueLink(
            @PathVariable Long id,
            @RequestBody CreateIssueLinkRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(issueLinkService.createLink(
                id, request.getTargetIssueId(), request.getRelationType(), currentUser));
    }

    @DeleteMapping("/{id}/links/{linkId}")
    @Operation(summary = "Delete a relation of an issue")
    public ResponseEntity<Void> deleteIssueLink(@PathVariable Long id, @PathVariable Long linkId) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        issueLinkService.deleteLink(id, linkId, currentUser);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/reactions")
    @Operation(summary = "List emoji reactions of an issue")
    public ResponseEntity<List<IssueReactionDTO>> getReactions(@PathVariable Long id) {
        return ResponseEntity.ok(issueReactionService.getReactions(id));
    }

    @PostMapping("/{id}/reactions")
    @Operation(summary = "Toggle the current user's emoji reaction on an issue")
    public ResponseEntity<List<IssueReactionDTO>> toggleReaction(
            @PathVariable Long id,
            @RequestBody Map<String, String> request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(issueReactionService.toggleReaction(id, request.get("emoji"), currentUser));
    }
}