package com.blake.pmis.service;

import com.blake.pmis.dto.TeamDTO;
import com.blake.pmis.dto.UserDTO;
import com.blake.pmis.entity.Team;
import com.blake.pmis.entity.TeamIssueCounter;
import com.blake.pmis.entity.TeamMember;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.Role;
import com.blake.pmis.repository.TeamIssueCounterRepository;
import com.blake.pmis.repository.TeamMemberRepository;
import com.blake.pmis.repository.TeamRepository;
import com.blake.pmis.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class TeamService {

    private static final Pattern IDENTIFIER_PATTERN = Pattern.compile("^[A-Z0-9]{2,10}$");

    private final TeamRepository teamRepository;
    private final UserRepository userRepository;
    private final TeamMemberRepository teamMemberRepository;
    private final TeamIssueCounterRepository teamIssueCounterRepository;

    @Transactional(readOnly = true)
    public List<TeamDTO> getAllTeams() {
        return teamRepository.findAll().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public TeamDTO getTeamById(Long id) {
        return teamRepository.findById(id)
                .map(this::convertToDTO)
                .orElseThrow(() -> new RuntimeException("Team not found with id: " + id));
    }

    @Transactional(readOnly = true)
    public TeamDTO getTeamByIdentifier(String identifier) {
        return teamRepository.findByIdentifier(identifier)
                .map(this::convertToDTO)
                .orElseThrow(() -> new RuntimeException("Team not found with identifier: " + identifier));
    }

    @Transactional
    public TeamDTO createTeam(TeamDTO teamDTO) {
        String identifier = normalizeIdentifier(teamDTO.getIdentifier());
        validateIdentifier(identifier);
        if (teamRepository.existsByIdentifierIgnoreCase(identifier)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Team identifier already exists");
        }
        teamDTO.setIdentifier(identifier);

        Team team = convertToEntity(teamDTO);
        Team savedTeam;
        try {
            savedTeam = teamRepository.save(team);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Team identifier already exists");
        }

        teamIssueCounterRepository.save(TeamIssueCounter.builder()
                .teamId(savedTeam.getId())
                .nextIssueNumber(1)
                .build());
        
        if (savedTeam.getOwnerId() != null) {
            addTeamMember(savedTeam.getId(), savedTeam.getOwnerId(), Role.TEAM_MEMBER);
        }
        
        return convertToDTO(savedTeam);
    }

    @Transactional
    public TeamDTO updateTeam(Long id, TeamDTO teamDTO) {
        Team existingTeam = teamRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Team not found with id: " + id));

        String identifier = normalizeIdentifier(teamDTO.getIdentifier());
        validateIdentifier(identifier);
        boolean changed = !existingTeam.getIdentifier().equalsIgnoreCase(identifier);
        if (changed && teamRepository.existsByIdentifierIgnoreCaseAndIdNot(identifier, id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Team identifier already exists");
        }

        existingTeam.setIdentifier(identifier);
        existingTeam.setName(teamDTO.getName());
        existingTeam.setDescription(teamDTO.getDescription());
        existingTeam.setMemberCount(teamDTO.getMemberCount());
        existingTeam.setLeadName(teamDTO.getLeadName());

        Team updatedTeam;
        try {
            updatedTeam = teamRepository.save(existingTeam);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Team identifier already exists");
        }
        return convertToDTO(updatedTeam);
    }

    @Transactional
    public void deleteTeam(Long id) {
        if (!teamRepository.existsById(id)) {
            throw new RuntimeException("Team not found with id: " + id);
        }
        
        teamMemberRepository.deleteByTeamId(id);
        teamIssueCounterRepository.deleteByTeamId(id);

        teamRepository.deleteById(id);
    }

    @Transactional
    public void addTeamMember(Long teamId, Long userId, Role role) {
        if (!teamRepository.existsById(teamId)) {
            throw new RuntimeException("Team not found with id: " + teamId);
        }
        if (!userRepository.existsById(userId)) {
            throw new RuntimeException("User not found with id: " + userId);
        }
        if (teamMemberRepository.existsByTeamIdAndUserId(teamId, userId)) {
            throw new RuntimeException("User is already a member of this team");
        }
        
        TeamMember teamMember = TeamMember.builder()
                .teamId(teamId)
                .userId(userId)
                .role(role)
                .build();
        teamMemberRepository.save(teamMember);
        
        updateMemberCount(teamId);
    }

    @Transactional
    public void removeTeamMember(Long teamId, Long userId) {
        if (!teamMemberRepository.existsByTeamIdAndUserId(teamId, userId)) {
            throw new RuntimeException("User is not a member of this team");
        }
        
        teamMemberRepository.deleteByTeamIdAndUserId(teamId, userId);
        
        updateMemberCount(teamId);
    }

    @Transactional
    public void updateTeamMemberRole(Long teamId, Long userId, Role role) {
        TeamMember teamMember = teamMemberRepository.findByTeamIdAndUserId(teamId, userId)
                .orElseThrow(() -> new RuntimeException("User is not a member of this team"));
        
        teamMember.setRole(role);
        teamMemberRepository.save(teamMember);
    }

    @Transactional(readOnly = true)
    public List<UserDTO> getTeamMembers(Long teamId) {
        if (!teamRepository.existsById(teamId)) {
            throw new RuntimeException("Team not found with id: " + teamId);
        }
        
        return teamMemberRepository.findByTeamId(teamId).stream()
                .map(tm -> userRepository.findById(tm.getUserId())
                        .map(this::convertUserToDTO)
                        .orElse(null))
                .filter(u -> u != null)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<TeamDTO> getTeamsForUser(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user != null && user.getRole() == Role.ADMIN) {
            return teamRepository.findAll().stream()
                    .map(this::convertToDTO)
                    .collect(Collectors.toList());
        }
        
        List<Team> memberTeams = teamMemberRepository.findByUserId(userId).stream()
                .map(tm -> teamRepository.findById(tm.getTeamId()).orElse(null))
                .filter(t -> t != null)
                .collect(Collectors.toList());
        
        List<Team> ownedTeams = teamRepository.findByOwnerId(userId);
        
        return Stream.concat(memberTeams.stream(), ownedTeams.stream())
                .distinct()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<TeamDTO> getTeamsByIds(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        return teamRepository.findAllById(ids).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public Role getUserRoleInTeam(Long teamId, Long userId) {
        return teamMemberRepository.findByTeamIdAndUserId(teamId, userId)
                .map(TeamMember::getRole)
                .orElse(null);
    }

    @Transactional(readOnly = true)
    public boolean isTeamOwner(Long teamId, Long userId) {
        Team team = teamRepository.findById(teamId)
                .orElseThrow(() -> new RuntimeException("Team not found with id: " + teamId));
        return team.getOwnerId().equals(userId);
    }

    @Transactional(readOnly = true)
    public boolean hasTeamPermission(Long teamId, Long userId, Role requiredRole) {
        Team team = teamRepository.findById(teamId)
                .orElseThrow(() -> new RuntimeException("Team not found with id: " + teamId));
        
        if (team.getOwnerId().equals(userId)) {
            return true;
        }
        
        return teamMemberRepository.findByTeamIdAndUserId(teamId, userId)
                .map(tm -> {
                    if (requiredRole == Role.ADMIN) {
                        return tm.getRole() == Role.ADMIN;
                    } else if (requiredRole == Role.TEAM_OWNER) {
                        return tm.getRole() == Role.ADMIN || tm.getRole() == Role.TEAM_OWNER;
                    }
                    return true;
                })
                .orElse(false);
    }

    private void updateMemberCount(Long teamId) {
        Team team = teamRepository.findById(teamId).orElseThrow();
        int memberCount = (int) teamMemberRepository.findByTeamId(teamId).size();
        team.setMemberCount(memberCount);
        teamRepository.save(team);
    }

    private UserDTO convertUserToDTO(User user) {
        return UserDTO.builder()
                .id(user.getId())
                .email(user.getEmail())
                .name(user.getName())
                .role(user.getRole())
                .organizationId(user.getOrganizationId())
                .departmentId(user.getDepartmentId())
                .build();
    }

    private String normalizeIdentifier(String rawIdentifier) {
        if (rawIdentifier == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Identifier is required");
        }
        return rawIdentifier.trim().toUpperCase();
    }

    private void validateIdentifier(String identifier) {
        if (!IDENTIFIER_PATTERN.matcher(identifier).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Team identifier must contain 2-10 uppercase letters or digits");
        }
    }

    private TeamDTO convertToDTO(Team team) {
        String ownerName = userRepository.findById(team.getOwnerId())
                .map(User::getName)
                .orElse("Unknown");
        
        return TeamDTO.builder()
                .id(team.getId())
                .identifier(team.getIdentifier())
                .name(team.getName())
                .description(team.getDescription())
                .memberCount(team.getMemberCount())
                .leadName(team.getLeadName())
                .ownerName(ownerName)
                .ownerId(team.getOwnerId())
                .build();
    }

    private Team convertToEntity(TeamDTO teamDTO) {
        return Team.builder()
                .identifier(teamDTO.getIdentifier())
                .name(teamDTO.getName())
                .description(teamDTO.getDescription())
                .memberCount(teamDTO.getMemberCount())
                .leadName(teamDTO.getLeadName())
                .ownerId(teamDTO.getOwnerId())
                .build();
    }

    @Transactional
    public TeamDTO transferOwnership(Long teamId, Long newOwnerId) {
        Team team = teamRepository.findById(teamId)
                .orElseThrow(() -> new RuntimeException("Team not found with id: " + teamId));
        
        if (!userRepository.existsById(newOwnerId)) {
            throw new RuntimeException("User not found with id: " + newOwnerId);
        }
        
        if (!teamMemberRepository.existsByTeamIdAndUserId(teamId, newOwnerId)) {
            throw new RuntimeException("New owner must be a member of the team");
        }
        
        Long oldOwnerId = team.getOwnerId();
        team.setOwnerId(newOwnerId);
        
        Team updatedTeam = teamRepository.save(team);
        
        return convertToDTO(updatedTeam);
    }
}