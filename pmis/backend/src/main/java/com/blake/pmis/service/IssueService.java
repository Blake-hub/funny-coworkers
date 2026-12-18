package com.blake.pmis.service;

import com.blake.pmis.dto.CreateIssueDTO;
import com.blake.pmis.dto.IssueDTO;
import com.blake.pmis.dto.IssueKeyResolutionDTO;
import com.blake.pmis.dto.UpdateIssueDTO;
import com.blake.pmis.entity.Issue;
import com.blake.pmis.entity.IssueKey;
import com.blake.pmis.entity.Project;
import com.blake.pmis.entity.ProjectTeam;
import com.blake.pmis.entity.Team;
import com.blake.pmis.entity.TeamMember;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.entity.enumeration.Role;
import com.blake.pmis.exception.TeamProjectConflictException;
import com.blake.pmis.repository.IssueAttachmentRepository;
import com.blake.pmis.repository.IssueCommentRepository;
import com.blake.pmis.repository.IssueFollowerRepository;
import com.blake.pmis.repository.IssueKeyRepository;
import com.blake.pmis.repository.IssueLinkRepository;
import com.blake.pmis.repository.IssueMentionRepository;
import com.blake.pmis.repository.IssueReactionRepository;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.IssueStatusDefinitionRepository;
import com.blake.pmis.repository.ProjectRepository;
import com.blake.pmis.repository.ProjectTeamRepository;
import com.blake.pmis.repository.TeamIssueCounterRepository;
import com.blake.pmis.repository.TeamMemberRepository;
import com.blake.pmis.repository.TeamRepository;
import com.blake.pmis.repository.UserRepository;
import com.blake.pmis.entity.TeamIssueCounter;
import com.blake.pmis.util.TextDiffUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class IssueService {

    private final IssueRepository issueRepository;
    private final ProjectRepository projectRepository;
    private final TeamRepository teamRepository;
    private final UserRepository userRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final TeamIssueCounterRepository teamIssueCounterRepository;
    private final IssueKeyRepository issueKeyRepository;
    private final ProjectTeamRepository projectTeamRepository;
    private final UserPreferenceService userPreferenceService;
    private final IssueCommentRepository issueCommentRepository;
    private final IssueAttachmentRepository issueAttachmentRepository;
    private final IssueLinkRepository issueLinkRepository;
    private final IssueReactionRepository issueReactionRepository;
    private final IssueFollowerRepository issueFollowerRepository;
    private final IssueMentionRepository issueMentionRepository;
    private final IssueStatusDefinitionRepository issueStatusDefinitionRepository;
    private final IssueEngagementService issueEngagementService;
    private final ChangeLogService changeLogService;

    private static final String ACTION_ADD_TEAM = "ADD_TEAM_TO_PROJECT";
    private static final String ACTION_DETACH_PROJECT = "DETACH_PROJECT";
    private static final String ACTION_MOVE_TO_PROJECT_TEAM = "MOVE_TO_PROJECT_TEAM";

    @Transactional(readOnly = true)
    public List<IssueDTO> getIssuesByProject(Long projectId) {
        List<Issue> issues;
        if (projectId != null) {
            issues = issueRepository.findByProjectIdOrderByStatusIdAscSortOrderAsc(projectId);
        } else {
            issues = issueRepository.findAll();
        }
        return issues.stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    /**
     * Personal scope: assigned to me ∪ created by me ∪ followed by me ∪
     * mentioned in a description/comment ∪ commented by me. Deduplicated and
     * ordered by last update, newest first.
     */
    @Transactional(readOnly = true)
    public List<IssueDTO> getMyIssues(Long userId) {
        java.util.Map<Long, Issue> merged = new java.util.LinkedHashMap<>();
        issueRepository.findByAssigneeIdOrReporterIdOrderByUpdatedAtDesc(userId, userId)
                .forEach(issue -> merged.put(issue.getId(), issue));

        List<Long> relatedIds = new ArrayList<>();
        relatedIds.addAll(issueFollowerRepository.findIssueIdsByUserId(userId));
        relatedIds.addAll(issueMentionRepository.findIssueIdsByUserId(userId));
        relatedIds.addAll(issueCommentRepository.findIssueIdsByUserId(userId));
        for (Long issueId : relatedIds) {
            if (!merged.containsKey(issueId)) {
                issueRepository.findById(issueId).ifPresent(issue -> merged.put(issue.getId(), issue));
            }
        }

        return merged.values().stream()
                .sorted(Comparator.comparing(Issue::getUpdatedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<IssueDTO> getIssuesByTeam(Long teamId) {
        return issueRepository.findByTeamIdOrderByStatusIdAscSortOrderAsc(teamId).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<IssueDTO> getIssuesForUser(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return new ArrayList<>();
        }

        if (user.getRole() == Role.ADMIN) {
            return issueRepository.findAll().stream()
                    .map(this::convertToDTO)
                    .collect(Collectors.toList());
        }

        List<Long> memberTeamIds = teamMemberRepository.findByUserId(userId).stream()
                .map(TeamMember::getTeamId)
                .collect(Collectors.toList());

        List<Long> ownedTeamIds = teamRepository.findByOwnerId(userId).stream()
                .map(Team::getId)
                .collect(Collectors.toList());

        List<Long> allTeamIds = new ArrayList<>(new HashSet<>(memberTeamIds));
        allTeamIds.addAll(ownedTeamIds);

        if (allTeamIds.isEmpty()) {
            return new ArrayList<>();
        }

        return issueRepository.findByTeamIdIn(allTeamIds).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public IssueKeyResolutionDTO resolveIssueKey(String identifier, Integer number) {
        String normalized = identifier == null ? "" : identifier.trim().toUpperCase();
        IssueKey key = issueKeyRepository.findByIdentifierAndNumber(normalized, number)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue key not found"));
        Issue issue = issueRepository.findById(key.getIssueId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue not found"));
        IssueKey currentKey = issueKeyRepository.findByIssueIdAndIsCurrentTrue(issue.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue key not found"));
        return IssueKeyResolutionDTO.builder()
                .issueId(issue.getId())
                .currentKey(currentKey.getIdentifier() + "-" + currentKey.getNumber())
                .current(Boolean.TRUE.equals(key.getIsCurrent()))
                .build();
    }

    @Transactional(readOnly = true)
    public IssueDTO getIssue(Long id) {
        Issue issue = issueRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Issue not found with id: " + id));
        return convertToDTO(issue);
    }

    @Transactional
    public IssueDTO createIssue(CreateIssueDTO dto, User currentUser) {
        if (dto.getTeamId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Team is required");
        }
        Team team = teamRepository.findById(dto.getTeamId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Team not found with id: " + dto.getTeamId()));

        Project project = null;
        if (dto.getProjectId() != null) {
            project = projectRepository.findById(dto.getProjectId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Project not found with id: " + dto.getProjectId()));
            project = resolveProjectConflict(project, team, dto.getConflictResolution(),
                    List.of(ACTION_ADD_TEAM, ACTION_DETACH_PROJECT), currentUser);
        }

        Issue issue = Issue.builder()
                .title(dto.getTitle())
                .description(dto.getDescription())
                .statusId(dto.getStatusId() != null ? dto.getStatusId() : 1)
                .priorityId(dto.getPriorityId())
                .dueDate(dto.getDueDate())
                .project(project)
                .build();

        assignIssueKey(issue, team);

        if (dto.getAssigneeId() != null) {
            User assignee = userRepository.findById(dto.getAssigneeId())
                    .orElseThrow(() -> new RuntimeException("User not found with id: " + dto.getAssigneeId()));
            issue.setAssignee(assignee);
        }

        if (dto.getReporterId() != null) {
            User reporter = userRepository.findById(dto.getReporterId())
                    .orElseThrow(() -> new RuntimeException("User not found with id: " + dto.getReporterId()));
            issue.setReporter(reporter);
        }

        Integer maxSortOrder = issueRepository.findMaxSortOrderByStatusId(issue.getStatusId()).orElse(-1);
        issue.setSortOrder(maxSortOrder + 1);

        Issue saved = issueRepository.save(issue);

        Long actorId = currentUser != null ? currentUser.getId() : null;
        Long initialVersionId = null;
        if (saved.getDescription() != null && !saved.getDescription().isBlank()) {
            initialVersionId = changeLogService.captureVersion(
                    ChangeEntityType.ISSUE, saved.getId(), saved.getDescription(), null, actorId);
        }
        changeLogService.record(ChangeEntityType.ISSUE, saved.getId(), ChangeAction.CREATE,
                null, null, saved.getTitle(), null, saved.getTitle(), initialVersionId, actorId);

        issueKeyRepository.save(IssueKey.builder()
                .issueId(saved.getId())
                .teamId(team.getId())
                .identifier(saved.getTeamIdentifierSnapshot())
                .number(saved.getTeamIssueNumber())
                .isCurrent(true)
                .validFrom(LocalDateTime.now())
                .reason("CREATE")
                .build());

        if (currentUser != null) {
            userPreferenceService.recordLastTeam(currentUser.getId(), team.getId());
        }

        issueEngagementService.syncDescriptionMentions(saved.getId(), saved.getDescription());
        if (currentUser != null) {
            issueEngagementService.autoFollow(saved.getId(), currentUser.getId());
        }
        if (saved.getReporter() != null) {
            issueEngagementService.autoFollow(saved.getId(), saved.getReporter().getId());
        }
        if (saved.getAssignee() != null) {
            issueEngagementService.autoFollow(saved.getId(), saved.getAssignee().getId());
        }

        return convertToDTO(saved);
    }

    @Transactional
    public IssueDTO updateIssue(Long id, UpdateIssueDTO dto, User currentUser) {
        Issue issue = issueRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Issue not found with id: " + id));
        Long actorId = currentUser != null ? currentUser.getId() : null;

        boolean teamProvided = dto.getTeamId() != null;
        boolean projectProvided = dto.getProjectId() != null;
        boolean assignmentChange = teamProvided || projectProvided;

        Team previousTeam = issue.getTeam();
        Project previousProject = issue.getProject();
        Team finalTeam = previousTeam;
        Project finalProject = issue.getProject();

        if (assignmentChange) {
            assertCanModifyAssignment(issue, currentUser);

            if (teamProvided) {
                finalTeam = teamRepository.findById(dto.getTeamId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Team not found with id: " + dto.getTeamId()));
            }
            if (projectProvided) {
                finalProject = dto.getProjectId() == 0
                        ? null
                        : projectRepository.findById(dto.getProjectId())
                                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                        "Project not found with id: " + dto.getProjectId()));
            }

            if (finalProject != null && !projectHasTeam(finalProject, finalTeam.getId())) {
                List<String> allowedActions = projectProvided
                        ? List.of(ACTION_ADD_TEAM, ACTION_MOVE_TO_PROJECT_TEAM)
                        : List.of(ACTION_ADD_TEAM, ACTION_DETACH_PROJECT);
                finalProject = resolveProjectConflict(finalProject, finalTeam, dto.getConflictResolution(),
                        allowedActions, currentUser);
                if (ACTION_MOVE_TO_PROJECT_TEAM.equals(dto.getConflictResolution())
                        && projectProvided && dto.getProjectId() != 0) {
                    // Moving to the target project's primary team changes the issue team as well.
                    Team primaryTeam = resolvePrimaryTeam(finalProject);
                    if (primaryTeam != null) {
                        finalTeam = primaryTeam;
                    }
                }
            }

            if (previousTeam != null && !Objects.equals(previousTeam.getId(), finalTeam.getId())) {
                changeIssueTeam(issue, finalTeam);
            }
            issue.setTeam(finalTeam);
            issue.setProject(finalProject);
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "teamId",
                    previousTeam == null ? null : previousTeam.getIdentifier(),
                    finalTeam == null ? null : finalTeam.getIdentifier(), actorId);
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "projectId",
                    previousProject == null ? null : previousProject.getName(),
                    finalProject == null ? null : finalProject.getName(), actorId);
        }

        if (dto.getTitle() != null) {
            String oldTitle = issue.getTitle();
            issue.setTitle(dto.getTitle());
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "title", oldTitle, dto.getTitle(), actorId);
        }
        boolean descriptionChanged = false;
        if (dto.getDescription() != null) {
            String previousDescription = issue.getDescription();
            boolean sameDescription = Objects.equals(previousDescription, dto.getDescription());
            issue.setDescription(dto.getDescription());
            descriptionChanged = true;
            if (!sameDescription) {
                // Keep the pre-change body when this issue has no snapshot yet, so
                // the first revision after enabling history stays reviewable.
                if (!changeLogService.hasVersion(ChangeEntityType.ISSUE, id)
                        && previousDescription != null && !previousDescription.isBlank()) {
                    changeLogService.captureVersion(ChangeEntityType.ISSUE, id, previousDescription, null, actorId);
                }
                Long versionId = changeLogService.captureVersion(
                        ChangeEntityType.ISSUE, id, dto.getDescription(), null, actorId);
                String diff = TextDiffUtil.diffHtml(previousDescription, dto.getDescription());
                changeLogService.record(ChangeEntityType.ISSUE, id, ChangeAction.UPDATE, "description",
                        null, null, null, diff, versionId, actorId);
            }
        }
        if (dto.getStatusId() != null) {
            Integer oldStatusId = issue.getStatusId();
            issue.setStatusId(dto.getStatusId());
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "statusId",
                    oldStatusId == null ? null : String.valueOf(oldStatusId),
                    String.valueOf(dto.getStatusId()),
                    statusName(oldStatusId), statusName(dto.getStatusId()), actorId);
        }
        if (dto.getAssigneeId() != null) {
            User assignee = userRepository.findById(dto.getAssigneeId())
                    .orElseThrow(() -> new RuntimeException("User not found with id: " + dto.getAssigneeId()));
            String oldAssignee = issue.getAssignee() == null ? null : issue.getAssignee().getName();
            issue.setAssignee(assignee);
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "assigneeId",
                    oldAssignee, assignee.getName(), actorId);
        }
        if (dto.getPriorityId() != null) {
            String oldPriority = issue.getPriorityId() == null ? null : String.valueOf(issue.getPriorityId());
            issue.setPriorityId(dto.getPriorityId());
            changeLogService.recordField(ChangeEntityType.ISSUE, id, "priorityId",
                    oldPriority, String.valueOf(dto.getPriorityId()), actorId);
        }
        if (Boolean.TRUE.equals(dto.getClearDueDate())) {
            LocalDate oldDueDate = issue.getDueDate();
            if (oldDueDate != null) {
                issue.setDueDate(null);
                changeLogService.recordField(ChangeEntityType.ISSUE, id, "dueDate",
                        oldDueDate.toString(), null, actorId);
            }
        } else if (dto.getDueDate() != null) {
            LocalDate oldDueDate = issue.getDueDate();
            if (!Objects.equals(oldDueDate, dto.getDueDate())) {
                issue.setDueDate(dto.getDueDate());
                changeLogService.recordField(ChangeEntityType.ISSUE, id, "dueDate",
                        oldDueDate == null ? null : oldDueDate.toString(), dto.getDueDate().toString(), actorId);
            }
        }

        Issue saved = issueRepository.save(issue);
        if (descriptionChanged) {
            issueEngagementService.syncDescriptionMentions(saved.getId(), saved.getDescription());
        }
        if (dto.getAssigneeId() != null) {
            issueEngagementService.autoFollow(saved.getId(), dto.getAssigneeId());
        }
        return convertToDTO(saved);
    }

    @Transactional
    public void deleteIssue(Long id, User currentUser) {
        Issue issue = issueRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Issue not found with id: " + id));
        changeLogService.record(ChangeEntityType.ISSUE, id, ChangeAction.DELETE,
                null, null, issue.getTitle(), null, issue.getTitle(), null,
                currentUser != null ? currentUser.getId() : null);
        issueAttachmentRepository.deleteByIssueId(id);
        issueLinkRepository.deleteByFromIssueId(id);
        issueLinkRepository.deleteByToIssueId(id);
        issueReactionRepository.deleteByIssueId(id);
        issueRepository.deleteById(id);
    }

    private String statusName(Integer statusId) {
        if (statusId == null) {
            return null;
        }
        return issueStatusDefinitionRepository.findById(Long.valueOf(statusId))
                .map(status -> status.getName())
                .orElse(String.valueOf(statusId));
    }

    @Transactional
    public IssueDTO updateIssueStatus(Long id, Integer statusId, Integer sortOrder, User currentUser) {
        Issue issue = issueRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Issue not found with id: " + id));

        Integer oldStatusId = issue.getStatusId();
        issue.setStatusId(statusId);
        if (sortOrder != null) {
            issue.setSortOrder(sortOrder);
        } else {
            Integer maxSortOrder = issueRepository.findMaxSortOrderByStatusId(statusId).orElse(-1);
            issue.setSortOrder(maxSortOrder + 1);
        }

        changeLogService.recordField(ChangeEntityType.ISSUE, id, "statusId",
                oldStatusId == null ? null : String.valueOf(oldStatusId),
                statusId == null ? null : String.valueOf(statusId),
                statusName(oldStatusId), statusName(statusId),
                currentUser != null ? currentUser.getId() : null);

        Issue saved = issueRepository.save(issue);
        return convertToDTO(saved);
    }

    @Transactional
    public IssueDTO updateIssueSortOrder(Long id, Integer sortOrder) {
        Issue issue = issueRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Issue not found with id: " + id));

        issue.setSortOrder(sortOrder);
        Issue saved = issueRepository.save(issue);
        return convertToDTO(saved);
    }

    /**
     * Resolves the team/project mismatch. Returns the project that should be kept
     * (null when the caller chose to detach the project).
     */
    private Project resolveProjectConflict(Project project, Team team, String resolution,
                                           List<String> allowedActions, User currentUser) {
        if (project == null || projectHasTeam(project, team.getId())) {
            return project;
        }
        if (ACTION_ADD_TEAM.equals(resolution)) {
            linkTeamToProject(project.getId(), team.getId(), currentUser);
            return project;
        }
        if (ACTION_DETACH_PROJECT.equals(resolution) && allowedActions.contains(ACTION_DETACH_PROJECT)) {
            return null;
        }
        if (ACTION_MOVE_TO_PROJECT_TEAM.equals(resolution) && allowedActions.contains(ACTION_MOVE_TO_PROJECT_TEAM)) {
            return project;
        }
        throw new TeamProjectConflictException(projectTeamIds(project), allowedActions);
    }

    private boolean projectHasTeam(Project project, Long teamId) {
        List<ProjectTeam> links = projectTeamRepository.findByProjectId(project.getId());
        if (links.isEmpty()) {
            return Objects.equals(project.getTeamId(), teamId);
        }
        return links.stream().anyMatch(link -> Objects.equals(link.getTeamId(), teamId));
    }

    private List<Long> projectTeamIds(Project project) {
        List<Long> teamIds = projectTeamRepository.findByProjectId(project.getId()).stream()
                .map(ProjectTeam::getTeamId)
                .collect(Collectors.toList());
        if (teamIds.isEmpty() && project.getTeamId() != null) {
            teamIds.add(project.getTeamId());
        }
        return teamIds;
    }

    private void linkTeamToProject(Long projectId, Long teamId, User currentUser) {
        if (projectTeamRepository.existsByProjectIdAndTeamId(projectId, teamId)) {
            return;
        }
        projectTeamRepository.save(ProjectTeam.builder()
                .projectId(projectId)
                .teamId(teamId)
                .primaryFlag(false)
                .addedBy(currentUser != null ? currentUser.getId() : null)
                .build());
    }

    private Team resolvePrimaryTeam(Project project) {
        return projectTeamRepository.findByProjectIdAndPrimaryFlagTrue(project.getId())
                .map(link -> teamRepository.findById(link.getTeamId()).orElse(null))
                .orElseGet(() -> project.getTeamId() != null
                        ? teamRepository.findById(project.getTeamId()).orElse(null)
                        : null);
    }

    private void assertCanModifyAssignment(Issue issue, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        if (Role.ADMIN.equals(user.getRole())) {
            return;
        }
        if (issue.getReporter() != null && user.getId().equals(issue.getReporter().getId())) {
            return;
        }
        if (issue.getTeam() != null
                && teamRepository.existsByIdAndOwnerId(issue.getTeam().getId(), user.getId())) {
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "You are not allowed to change the team or project of this issue");
    }

    /**
     * Moves the issue to a new team: closes the current key, allocates a new
     * number/snapshot and records the history entry in the same transaction.
     */
    private void changeIssueTeam(Issue issue, Team newTeam) {
        issueKeyRepository.findByIssueIdAndIsCurrentTrue(issue.getId()).ifPresent(old -> {
            old.setIsCurrent(false);
            old.setValidTo(LocalDateTime.now());
            issueKeyRepository.save(old);
        });
        assignIssueKey(issue, newTeam);
        issueKeyRepository.save(IssueKey.builder()
                .issueId(issue.getId())
                .teamId(newTeam.getId())
                .identifier(issue.getTeamIdentifierSnapshot())
                .number(issue.getTeamIssueNumber())
                .isCurrent(true)
                .validFrom(LocalDateTime.now())
                .reason("TEAM_CHANGE")
                .build());
    }

    /**
     * Allocates the next number for the team and snapshots the team identifier.
     * Historical keys are skipped so old human-readable URLs stay unambiguous.
     */
    private void assignIssueKey(Issue issue, Team team) {
        String identifier = team.getIdentifier().toUpperCase();
        TeamIssueCounter counter = teamIssueCounterRepository.findByTeamIdWithLock(team.getId())
                .orElseThrow(() -> new IllegalStateException("Issue counter missing for team " + team.getId()));

        int number = counter.getNextIssueNumber();
        while (issueKeyRepository.existsByIdentifierAndNumber(identifier, number)) {
            number++;
        }

        issue.setTeam(team);
        issue.setTeamIdentifierSnapshot(identifier);
        issue.setTeamIssueNumber(number);

        counter.setNextIssueNumber(number + 1);
        teamIssueCounterRepository.save(counter);
    }

    private IssueDTO convertToDTO(Issue entity) {
        return IssueDTO.builder()
                .id(entity.getId())
                .projectId(entity.getProject() != null ? entity.getProject().getId() : null)
                .teamId(entity.getTeam() != null ? entity.getTeam().getId() : null)
                .teamIdentifier(entity.getTeamIdentifierSnapshot() != null
                        ? entity.getTeamIdentifierSnapshot()
                        : (entity.getTeam() != null ? entity.getTeam().getIdentifier() : null))
                .teamIssueNumber(entity.getTeamIssueNumber())
                .title(entity.getTitle())
                .description(entity.getDescription())
                .statusId(entity.getStatusId())
                .sortOrder(entity.getSortOrder())
                .assigneeId(entity.getAssignee() != null ? entity.getAssignee().getId() : null)
                .assigneeName(entity.getAssignee() != null ? entity.getAssignee().getName() : null)
                .reporterId(entity.getReporter() != null ? entity.getReporter().getId() : null)
                .reporterName(entity.getReporter() != null ? entity.getReporter().getName() : null)
                .priorityId(entity.getPriorityId())
                .dueDate(entity.getDueDate())
                .createdAt(entity.getCreatedAt())
                .updatedAt(entity.getUpdatedAt())
                .build();
    }
}