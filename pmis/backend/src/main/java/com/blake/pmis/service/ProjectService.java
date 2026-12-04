package com.blake.pmis.service;

import com.blake.pmis.dto.*;
import com.blake.pmis.entity.*;
import com.blake.pmis.entity.enumaration.ProjectPriority;
import com.blake.pmis.entity.enumaration.ProjectStatus;
import com.blake.pmis.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ProjectService {

    private final ProjectRepository projectRepository;
    private final MilestoneRepository milestoneRepository;
    private final ProjectMemberRepository projectMemberRepository;
    private final LabelDefinitionRepository labelDefinitionRepository;
    private final ProjectLabelAssignmentRepository projectLabelAssignmentRepository;
    private final UserRepository userRepository;
    private final IssueRepository issueRepository;
    private final TeamRepository teamRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final ProjectTeamRepository projectTeamRepository;
    private final TeamService teamService;

    @Transactional(readOnly = true)
    public List<ProjectDTO> getAllProjects() {
        return projectRepository.findAll().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<ProjectDTO> getProjectsByTeam(Long teamId) {
        return projectRepository.findAll().stream()
                .filter(project -> resolveTeamIds(project).contains(teamId))
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    /**
     * Personal scope: projects the user leads, created, or is a member of.
     * The member table may be empty or contain rows without a role, both are valid.
     */
    @Transactional(readOnly = true)
    public List<ProjectDTO> getMyProjects(Long userId) {
        java.util.Set<Long> projectIds = new java.util.LinkedHashSet<>();
        projectRepository.findByLeaderId(userId).stream()
                .map(Project::getId)
                .forEach(projectIds::add);
        projectRepository.findByCreatedBy(userId).stream()
                .map(Project::getId)
                .forEach(projectIds::add);
        projectMemberRepository.findByUserId(userId).stream()
                .map(ProjectMember::getProjectId)
                .forEach(projectIds::add);

        return projectRepository.findAll().stream()
                .filter(project -> projectIds.contains(project.getId()))
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    /**
     * Team-visible scope used by issue dialogs: all projects linked to teams the
     * user belongs to or owns. Admins see every project.
     */
    @Transactional(readOnly = true)
    public List<ProjectDTO> getAccessibleProjects(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return new ArrayList<>();
        }

        if (user.getRole() == com.blake.pmis.entity.enumeration.Role.ADMIN) {
            return projectRepository.findAll().stream()
                    .map(this::convertToDTO)
                    .collect(Collectors.toList());
        }

        List<Long> memberTeamIds = teamMemberRepository.findByUserId(userId).stream()
                .map(tm -> tm.getTeamId())
                .collect(Collectors.toList());

        List<Long> ownedTeamIds = teamRepository.findByOwnerId(userId).stream()
                .map(Team::getId)
                .collect(Collectors.toList());

        java.util.Set<Long> allTeamIds = new java.util.HashSet<>(memberTeamIds);
        allTeamIds.addAll(ownedTeamIds);

        return projectRepository.findAll().stream()
                .filter(project -> resolveTeamIds(project).stream().anyMatch(allTeamIds::contains))
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public ProjectDTO getProjectById(Long id) {
        Project project = projectRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Project not found with id: " + id));
        return convertToDTO(project);
    }

    @Transactional(readOnly = true)
    public List<ProjectDTO> getProjectsByLeader(Long leaderId) {
        return projectRepository.findByLeaderId(leaderId).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional
    public ProjectDTO createProject(CreateProjectRequest request, User currentUser) {
        List<Long> teamIds = resolveRequestTeamIds(request);
        for (Long teamId : teamIds) {
            if (!teamRepository.existsById(teamId)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Team not found with id: " + teamId);
            }
        }
        Long primaryTeamId = resolvePrimaryTeamId(teamIds, request.getPrimaryTeamId(), request.getTeamId());

        Project project = Project.builder()
                .name(request.getName())
                .summary(request.getSummary())
                .description(request.getDescription())
                .status(request.getStatus() != null ? request.getStatus() : 1)
                .priority(request.getPriority() != null ? request.getPriority() : 0)
                .leaderId(request.getLeaderId())
                .createdBy(currentUser != null ? currentUser.getId() : null)
                .startDate(request.getStartDate())
                .endDate(request.getEndDate())
                .teamId(primaryTeamId)
                .progress(0)
                .build();

        Project savedProject = projectRepository.save(project);

        for (Long teamId : teamIds) {
            projectTeamRepository.save(ProjectTeam.builder()
                    .projectId(savedProject.getId())
                    .teamId(teamId)
                    .primaryFlag(teamId.equals(primaryTeamId))
                    .build());
        }

        if (request.getMemberIds() != null) {
            for (Long memberId : request.getMemberIds()) {
                ProjectMember member = ProjectMember.builder()
                        .projectId(savedProject.getId())
                        .userId(memberId)
                        .build();
                projectMemberRepository.save(member);
            }
        }

        ProjectMember leaderMember = ProjectMember.builder()
                .projectId(savedProject.getId())
                .userId(request.getLeaderId())
                .role("leader")
                .build();
        projectMemberRepository.save(leaderMember);

        if (request.getLabels() != null) {
            for (LabelAssignmentRequest labelRequest : request.getLabels()) {
                LabelDefinition label;
                if (labelRequest.getId() != null) {
                    label = labelDefinitionRepository.findById(labelRequest.getId())
                            .orElseThrow(() -> new RuntimeException("Label not found with id: " + labelRequest.getId()));
                } else if (labelRequest.getName() != null) {
                    label = labelDefinitionRepository.findByName(labelRequest.getName())
                            .orElseGet(() -> {
                                LabelDefinition newLabel = LabelDefinition.builder()
                                        .name(labelRequest.getName())
                                        .color(labelRequest.getColor() != null ? labelRequest.getColor() : "#6b7280")
                                        .build();
                                return labelDefinitionRepository.save(newLabel);
                            });
                } else {
                    continue;
                }

                if (!projectLabelAssignmentRepository.existsByProjectIdAndLabelId(savedProject.getId(), label.getId())) {
                    ProjectLabelAssignment assignment = ProjectLabelAssignment.builder()
                            .projectId(savedProject.getId())
                            .labelId(label.getId())
                            .build();
                    projectLabelAssignmentRepository.save(assignment);
                }
            }
        }

        if (request.getMilestones() != null) {
            for (CreateMilestoneRequest milestoneRequest : request.getMilestones()) {
                Milestone milestone = Milestone.builder()
                        .projectId(savedProject.getId())
                        .name(milestoneRequest.getName())
                        .description(milestoneRequest.getDescription())
                        .dueDate(milestoneRequest.getDueDate())
                        .completed(false)
                        .build();
                milestoneRepository.save(milestone);
            }
        }

        return convertToDTO(savedProject);
    }

    @Transactional
    public ProjectDTO updateProject(Long id, UpdateProjectRequest request) {
        Project existingProject = projectRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Project not found with id: " + id));

        if (request.getName() != null) {
            existingProject.setName(request.getName());
        }
        if (request.getSummary() != null) {
            existingProject.setSummary(request.getSummary());
        }
        if (request.getDescription() != null) {
            existingProject.setDescription(request.getDescription());
        }
        if (request.getStatus() != null) {
            existingProject.setStatus(request.getStatus());
        }
        if (request.getPriority() != null) {
            existingProject.setPriority(request.getPriority());
        }
        if (request.getLeaderId() != null) {
            existingProject.setLeaderId(request.getLeaderId());
        }
        if (request.getStartDate() != null) {
            existingProject.setStartDate(request.getStartDate());
        }
        if (request.getEndDate() != null) {
            existingProject.setEndDate(request.getEndDate());
        }
        if (request.getProgress() != null) {
            existingProject.setProgress(request.getProgress());
        }

        Project updatedProject = projectRepository.save(existingProject);
        return convertToDTO(updatedProject);
    }

    @Transactional
    public void deleteProject(Long id) {
        if (!projectRepository.existsById(id)) {
            throw new RuntimeException("Project not found with id: " + id);
        }
        milestoneRepository.deleteByProjectId(id);
        projectMemberRepository.deleteByProjectId(id);
        projectLabelAssignmentRepository.deleteByProjectId(id);
        projectTeamRepository.deleteByProjectId(id);
        projectRepository.deleteById(id);
    }

    @Transactional
    public void addMember(Long projectId, Long userId) {
        if (!projectRepository.existsById(projectId)) {
            throw new RuntimeException("Project not found with id: " + projectId);
        }
        if (!userRepository.existsById(userId)) {
            throw new RuntimeException("User not found with id: " + userId);
        }
        if (projectMemberRepository.findByProjectIdAndUserId(projectId, userId).isPresent()) {
            throw new RuntimeException("User is already a member of this project");
        }
        ProjectMember member = ProjectMember.builder()
                .projectId(projectId)
                .userId(userId)
                .build();
        projectMemberRepository.save(member);
    }

    @Transactional
    public void removeMember(Long projectId, Long userId) {
        ProjectMember member = projectMemberRepository.findByProjectIdAndUserId(projectId, userId)
                .orElseThrow(() -> new RuntimeException("Member not found in project"));
        projectMemberRepository.delete(member);
    }

    @Transactional
    public void assignLabel(Long projectId, Long labelId) {
        if (!projectRepository.existsById(projectId)) {
            throw new RuntimeException("Project not found with id: " + projectId);
        }
        if (!labelDefinitionRepository.existsById(labelId)) {
            throw new RuntimeException("Label not found with id: " + labelId);
        }
        if (projectLabelAssignmentRepository.existsByProjectIdAndLabelId(projectId, labelId)) {
            throw new RuntimeException("Label is already assigned to this project");
        }
        ProjectLabelAssignment assignment = ProjectLabelAssignment.builder()
                .projectId(projectId)
                .labelId(labelId)
                .build();
        projectLabelAssignmentRepository.save(assignment);
    }

    @Transactional
    public void removeLabel(Long projectId, Long labelId) {
        ProjectLabelAssignment assignment = projectLabelAssignmentRepository
                .findByProjectIdAndLabelId(projectId, labelId)
                .orElseThrow(() -> new RuntimeException("Label assignment not found"));
        projectLabelAssignmentRepository.delete(assignment);
    }

    @Transactional
    public void updateLabels(Long projectId, List<Long> labelIds) {
        projectLabelAssignmentRepository.deleteByProjectId(projectId);
        if (labelIds != null) {
            for (Long labelId : labelIds) {
                ProjectLabelAssignment assignment = ProjectLabelAssignment.builder()
                        .projectId(projectId)
                        .labelId(labelId)
                        .build();
                projectLabelAssignmentRepository.save(assignment);
            }
        }
    }

    @Transactional(readOnly = true)
    public List<TeamDTO> getProjectTeams(Long projectId) {
        Project project = findProject(projectId);
        return teamService.getTeamsByIds(resolveTeamIds(project));
    }

    @Transactional
    public ProjectDTO addTeamToProject(Long projectId, Long teamId, Boolean makePrimary, User user) {
        Project project = findProject(projectId);
        if (!teamRepository.existsById(teamId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found with id: " + teamId);
        }
        assertCanManageProjectTeam(project, teamId, user);

        ProjectTeam link = projectTeamRepository.findByProjectIdAndTeamId(projectId, teamId).orElse(null);
        if (link == null) {
            projectTeamRepository.save(ProjectTeam.builder()
                    .projectId(projectId)
                    .teamId(teamId)
                    .primaryFlag(false)
                    .addedBy(user.getId())
                    .build());
        }

        List<ProjectTeam> links = projectTeamRepository.findByProjectId(projectId);
        if (Boolean.TRUE.equals(makePrimary) || project.getTeamId() == null || links.size() == 1) {
            switchPrimaryTeam(project, links, teamId);
        }
        return convertToDTO(project);
    }

    @Transactional
    public void removeTeamFromProject(Long projectId, Long teamId, User user) {
        Project project = findProject(projectId);
        assertCanManageProjectTeam(project, teamId, user);

        ProjectTeam link = projectTeamRepository.findByProjectIdAndTeamId(projectId, teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Team is not linked to this project"));
        if (issueRepository.existsByProjectIdAndTeamId(projectId, teamId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Team still has issues in this project");
        }

        List<ProjectTeam> links = projectTeamRepository.findByProjectId(projectId);
        if (links.size() <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Project must keep at least one team");
        }
        if (Boolean.TRUE.equals(link.getPrimaryFlag())) {
            ProjectTeam nextPrimary = links.stream()
                    .filter(l -> !Objects.equals(l.getId(), link.getId()))
                    .min(Comparator.comparing(ProjectTeam::getTeamId))
                    .orElseThrow();
            switchPrimaryTeam(project, links, nextPrimary.getTeamId());
        }
        projectTeamRepository.delete(link);
    }

    @Transactional
    public ProjectDTO setPrimaryTeam(Long projectId, Long teamId, User user) {
        Project project = findProject(projectId);
        assertCanManageProjectTeam(project, teamId, user);

        projectTeamRepository.findByProjectIdAndTeamId(projectId, teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Team is not linked to this project"));
        List<ProjectTeam> links = projectTeamRepository.findByProjectId(projectId);
        switchPrimaryTeam(project, links, teamId);
        return convertToDTO(project);
    }

    private Project findProject(Long id) {
        return projectRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Project not found with id: " + id));
    }

    private List<Long> resolveTeamIds(Project project) {
        List<Long> teamIds = projectTeamRepository.findByProjectId(project.getId()).stream()
                .map(ProjectTeam::getTeamId)
                .collect(Collectors.toList());
        if (teamIds.isEmpty() && project.getTeamId() != null) {
            teamIds.add(project.getTeamId());
        }
        return teamIds;
    }

    private List<Long> resolveRequestTeamIds(CreateProjectRequest request) {
        List<Long> teamIds = new ArrayList<>();
        if (request.getTeamIds() != null) {
            request.getTeamIds().stream()
                    .filter(Objects::nonNull)
                    .distinct()
                    .forEach(teamIds::add);
        }
        if (teamIds.isEmpty() && request.getTeamId() != null) {
            teamIds.add(request.getTeamId());
        }
        if (teamIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one team is required");
        }
        return teamIds;
    }

    private Long resolvePrimaryTeamId(List<Long> teamIds, Long requestedPrimaryTeamId, Long legacyTeamId) {
        if (requestedPrimaryTeamId != null && teamIds.contains(requestedPrimaryTeamId)) {
            return requestedPrimaryTeamId;
        }
        if (legacyTeamId != null && teamIds.contains(legacyTeamId)) {
            return legacyTeamId;
        }
        return teamIds.get(0);
    }

    private void switchPrimaryTeam(Project project, List<ProjectTeam> links, Long newPrimaryTeamId) {
        projectTeamRepository.findByProjectIdAndPrimaryFlagTrue(project.getId())
                .filter(old -> !Objects.equals(old.getTeamId(), newPrimaryTeamId))
                .ifPresent(old -> {
                    old.setPrimaryFlag(false);
                    projectTeamRepository.saveAndFlush(old);
                });
        for (ProjectTeam link : links) {
            boolean shouldBePrimary = Objects.equals(link.getTeamId(), newPrimaryTeamId);
            if (!Boolean.valueOf(shouldBePrimary).equals(link.getPrimaryFlag())) {
                link.setPrimaryFlag(shouldBePrimary);
                projectTeamRepository.save(link);
            }
        }
        project.setTeamId(newPrimaryTeamId);
        projectRepository.save(project);
    }

    private void assertCanManageProjectTeam(Project project, Long teamId, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        if (com.blake.pmis.entity.enumeration.Role.ADMIN.equals(user.getRole())) {
            return;
        }
        if (project.getLeaderId() != null && project.getLeaderId().equals(user.getId())) {
            return;
        }
        if (teamRepository.existsByIdAndOwnerId(teamId, user.getId())) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "You are not allowed to manage teams for this project");
    }

    private ProjectDTO convertToDTO(Project project) {
        String leaderName = userRepository.findById(project.getLeaderId())
                .map(User::getName)
                .orElse(null);

        List<Milestone> milestones = milestoneRepository.findByProjectId(project.getId());
        List<MilestoneDTO> milestoneDTOs = milestones.stream()
                .map(m -> MilestoneDTO.builder()
                        .id(m.getId())
                        .projectId(m.getProjectId())
                        .name(m.getName())
                        .description(m.getDescription())
                        .dueDate(m.getDueDate())
                        .completed(m.getCompleted())
                        .createdAt(m.getCreatedAt())
                        .updatedAt(m.getUpdatedAt())
                        .build())
                .collect(Collectors.toList());

        List<ProjectLabelAssignment> labelAssignments = projectLabelAssignmentRepository.findByProjectId(project.getId());
        List<LabelDTO> labelDTOs = new ArrayList<>();
        for (ProjectLabelAssignment assignment : labelAssignments) {
            labelDefinitionRepository.findById(assignment.getLabelId())
                    .ifPresent(label -> labelDTOs.add(LabelDTO.builder()
                            .id(label.getId())
                            .name(label.getName())
                            .color(label.getColor())
                            .description(label.getDescription())
                            .createdAt(label.getCreatedAt())
                            .build()));
        }

        long memberCount = projectMemberRepository.countByProjectId(project.getId());
        long issueCount = issueRepository.countByProjectId(project.getId());
        long openIssues = issueRepository.countByProjectIdAndStatusIdNot(project.getId(), 4);

        List<ProjectTeam> projectTeams = projectTeamRepository.findByProjectId(project.getId());
        List<Long> teamIds = projectTeams.stream()
                .map(ProjectTeam::getTeamId)
                .collect(Collectors.toList());
        Long primaryTeamId = projectTeams.stream()
                .filter(link -> Boolean.TRUE.equals(link.getPrimaryFlag()))
                .map(ProjectTeam::getTeamId)
                .findFirst()
                .orElse(project.getTeamId());
        if (teamIds.isEmpty() && project.getTeamId() != null) {
            teamIds.add(project.getTeamId());
        }

        return ProjectDTO.builder()
                .id(project.getId())
                .name(project.getName())
                .summary(project.getSummary())
                .description(project.getDescription())
                .status(project.getStatus())
                .statusLabel(getStatusLabel(project.getStatus()))
                .priority(project.getPriority())
                .priorityLabel(getPriorityLabel(project.getPriority()))
                .leaderId(project.getLeaderId())
                .leaderName(leaderName)
                .createdBy(project.getCreatedBy())
                .startDate(project.getStartDate())
                .endDate(project.getEndDate())
                .progress(project.getProgress())
                .memberCount((int) memberCount)
                .issueCount((int) issueCount)
                .openIssues((int) openIssues)
                .teamIds(teamIds)
                .primaryTeamId(primaryTeamId)
                .labels(labelDTOs)
                .milestones(milestoneDTOs)
                .createdAt(project.getCreatedAt())
                .updatedAt(project.getUpdatedAt())
                .build();
    }

    private String getStatusLabel(Integer status) {
        try {
            return ProjectStatus.fromValue(status).getLabel();
        } catch (IllegalArgumentException e) {
            return "Unknown";
        }
    }

    private String getPriorityLabel(Integer priority) {
        try {
            return ProjectPriority.fromValue(priority).getLabel();
        } catch (IllegalArgumentException e) {
            return "Unknown";
        }
    }
}