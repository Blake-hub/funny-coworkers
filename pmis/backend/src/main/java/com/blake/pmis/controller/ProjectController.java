package com.blake.pmis.controller;

import com.blake.pmis.dto.AddProjectTeamRequest;
import com.blake.pmis.dto.CreateProjectRequest;
import com.blake.pmis.dto.PrimaryTeamRequest;
import com.blake.pmis.dto.ProjectDTO;
import com.blake.pmis.dto.TeamDTO;
import com.blake.pmis.dto.UpdateProjectRequest;
import com.blake.pmis.entity.User;
import com.blake.pmis.service.LabelService;
import com.blake.pmis.service.ProjectService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/projects")
@RequiredArgsConstructor
@Tag(name = "Projects", description = "Project management APIs")
public class ProjectController {

    private final ProjectService projectService;

    private User getCurrentUser() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            return null;
        }
        Object principal = authentication.getPrincipal();
        return principal instanceof User ? (User) principal : null;
    }

    @GetMapping
    @Operation(summary = "Get projects by scope (mine/team/all) or by team filter")
    public ResponseEntity<List<ProjectDTO>> getProjects(
            @RequestParam(required = false) Long teamId,
            @RequestParam(required = false) String scope) {
        if ("mine".equalsIgnoreCase(scope)) {
            User currentUser = getCurrentUser();
            if (currentUser == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
            }
            return ResponseEntity.ok(projectService.getMyProjects(currentUser.getId()));
        }
        if ("team".equalsIgnoreCase(scope)) {
            if (teamId == null) {
                return ResponseEntity.badRequest().build();
            }
            return ResponseEntity.ok(projectService.getProjectsByTeam(teamId));
        }
        if ("all".equalsIgnoreCase(scope)) {
            User currentUser = getCurrentUser();
            if (currentUser == null) {
                return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
            }
            if (currentUser.getRole() != com.blake.pmis.entity.enumeration.Role.ADMIN) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
            }
            return ResponseEntity.ok(projectService.getAllProjects());
        }
        if (teamId != null) {
            return ResponseEntity.ok(projectService.getProjectsByTeam(teamId));
        }
        return ResponseEntity.ok(projectService.getAllProjects());
    }

    @GetMapping("/accessible")
    @Operation(summary = "Get projects visible to the current user through their teams")
    public ResponseEntity<List<ProjectDTO>> getAccessibleProjects() {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(projectService.getAccessibleProjects(currentUser.getId()));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get project by ID")
    public ResponseEntity<ProjectDTO> getProjectById(@PathVariable Long id) {
        return ResponseEntity.ok(projectService.getProjectById(id));
    }

    @GetMapping("/leader/{leaderId}")
    @Operation(summary = "Get projects by leader")
    public ResponseEntity<List<ProjectDTO>> getProjectsByLeader(@PathVariable Long leaderId) {
        return ResponseEntity.ok(projectService.getProjectsByLeader(leaderId));
    }

    @GetMapping("/{id}/teams")
    @Operation(summary = "Get teams linked to a project")
    public ResponseEntity<List<TeamDTO>> getProjectTeams(@PathVariable Long id) {
        return ResponseEntity.ok(projectService.getProjectTeams(id));
    }

    @PostMapping("/{id}/teams")
    @Operation(summary = "Link a team to a project")
    public ResponseEntity<ProjectDTO> addTeamToProject(@PathVariable Long id,
                                                       @Valid @RequestBody AddProjectTeamRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(projectService.addTeamToProject(
                id, request.getTeamId(), request.getMakePrimary(), currentUser));
    }

    @DeleteMapping("/{id}/teams/{teamId}")
    @Operation(summary = "Unlink a team from a project (blocked while it still has issues)")
    public ResponseEntity<Void> removeTeamFromProject(@PathVariable Long id, @PathVariable Long teamId) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        projectService.removeTeamFromProject(id, teamId, currentUser);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{id}/primary-team")
    @Operation(summary = "Switch the primary team of a project")
    public ResponseEntity<ProjectDTO> setPrimaryTeam(@PathVariable Long id,
                                                     @Valid @RequestBody PrimaryTeamRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(projectService.setPrimaryTeam(id, request.getTeamId(), currentUser));
    }

    @PostMapping
    @Operation(summary = "Create a new project")
    public ResponseEntity<ProjectDTO> createProject(@Valid @RequestBody CreateProjectRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(projectService.createProject(request, getCurrentUser()));
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update a project")
    public ResponseEntity<ProjectDTO> updateProject(@PathVariable Long id, @Valid @RequestBody UpdateProjectRequest request) {
        return ResponseEntity.ok(projectService.updateProject(id, request, getCurrentUser()));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete a project")
    public ResponseEntity<Void> deleteProject(@PathVariable Long id) {
        projectService.deleteProject(id, getCurrentUser());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/members")
    @Operation(summary = "Add member to project")
    public ResponseEntity<Void> addMember(@PathVariable Long id, @RequestParam Long userId) {
        projectService.addMember(id, userId);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{id}/members/{userId}")
    @Operation(summary = "Remove member from project")
    public ResponseEntity<Void> removeMember(@PathVariable Long id, @PathVariable Long userId) {
        projectService.removeMember(id, userId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/labels/{labelId}")
    @Operation(summary = "Assign label to project")
    public ResponseEntity<Void> assignLabel(@PathVariable Long id, @PathVariable Long labelId) {
        projectService.assignLabel(id, labelId, getCurrentUser());
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{id}/labels/{labelId}")
    @Operation(summary = "Remove label from project")
    public ResponseEntity<Void> removeLabel(@PathVariable Long id, @PathVariable Long labelId) {
        projectService.removeLabel(id, labelId, getCurrentUser());
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/{id}/labels")
    @Operation(summary = "Update project labels")
    public ResponseEntity<Void> updateLabels(@PathVariable Long id, @RequestBody java.util.Map<String, List<Long>> request) {
        List<Long> labelIds = request.get("labelIds");
        projectService.updateLabels(id, labelIds, getCurrentUser());
        return ResponseEntity.ok().build();
    }
}