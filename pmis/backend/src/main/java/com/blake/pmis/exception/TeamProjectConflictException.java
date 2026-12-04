package com.blake.pmis.exception;

import java.util.List;

/**
 * Raised when an issue team is not linked to the target project and the caller
 * has not chosen one of the allowed resolution actions.
 */
public class TeamProjectConflictException extends RuntimeException {

    private final List<Long> projectTeamIds;
    private final List<String> allowedActions;

    public TeamProjectConflictException(List<Long> projectTeamIds, List<String> allowedActions) {
        super("TEAM_PROJECT_CONFLICT");
        this.projectTeamIds = projectTeamIds;
        this.allowedActions = allowedActions;
    }

    public List<Long> getProjectTeamIds() {
        return projectTeamIds;
    }

    public List<String> getAllowedActions() {
        return allowedActions;
    }
}
