package com.blake.pmis.service;

import com.blake.pmis.dto.UserPreferencesDTO;
import com.blake.pmis.entity.UserPreference;
import com.blake.pmis.repository.TeamRepository;
import com.blake.pmis.repository.UserPreferenceRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
@Slf4j
public class UserPreferenceService {

    private final UserPreferenceRepository userPreferenceRepository;
    private final TeamRepository teamRepository;

    @Transactional(readOnly = true)
    public UserPreferencesDTO getPreferences(Long userId) {
        Long lastTeamId = userPreferenceRepository.findById(userId)
                .map(UserPreference::getLastTeamId)
                .orElse(null);
        if (lastTeamId != null && !teamRepository.existsById(lastTeamId)) {
            lastTeamId = null;
        }
        return UserPreferencesDTO.builder().lastTeamId(lastTeamId).build();
    }

    @Transactional
    public UserPreferencesDTO setLastTeam(Long userId, Long teamId) {
        if (!teamRepository.existsById(teamId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Team not found with id: " + teamId);
        }
        UserPreference preference = userPreferenceRepository.findById(userId)
                .orElseGet(() -> UserPreference.builder().userId(userId).build());
        preference.setLastTeamId(teamId);
        userPreferenceRepository.save(preference);
        return UserPreferencesDTO.builder().lastTeamId(teamId).build();
    }

    /**
     * Records the last team used for issue creation in its own transaction so a
     * preference failure can never roll back the issue itself.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordLastTeam(Long userId, Long teamId) {
        try {
            UserPreference preference = userPreferenceRepository.findById(userId)
                    .orElseGet(() -> UserPreference.builder().userId(userId).build());
            preference.setLastTeamId(teamId);
            userPreferenceRepository.save(preference);
        } catch (RuntimeException ex) {
            log.warn("Failed to record last team preference for user {}: {}", userId, ex.getMessage());
        }
    }
}
