package com.blake.pmis.controller;

import com.blake.pmis.dto.CreateIssueCommentRequest;
import com.blake.pmis.dto.CreateIssueDTO;
import com.blake.pmis.dto.IssueCommentDTO;
import com.blake.pmis.dto.IssueDTO;
import com.blake.pmis.dto.IssueFollowStatusDTO;
import com.blake.pmis.dto.IssueKeyResolutionDTO;
import com.blake.pmis.dto.UpdateIssueDTO;
import com.blake.pmis.entity.User;
import com.blake.pmis.service.IssueEngagementService;
import com.blake.pmis.service.IssueService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/issues")
@RequiredArgsConstructor
@Tag(name = "Issues", description = "Issue Management APIs")
public class IssueController {

    private final IssueService issueService;
    private final IssueEngagementService issueEngagementService;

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
    public ResponseEntity<IssueDTO> createIssue(@RequestBody CreateIssueDTO dto) {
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
            @RequestBody UpdateIssueDTO dto) {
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
}