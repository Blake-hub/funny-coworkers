-- M3: project <-> team many-to-many relation with a single primary team per project.
-- projects.team_id stays as the denormalized primary team (write-through, read fallback).

CREATE TABLE project_teams (
    id BIGSERIAL PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES team(id),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    added_by BIGINT REFERENCES app_user(id),
    added_at TIMESTAMP NOT NULL DEFAULT now(),
    CONSTRAINT uq_project_teams_project_team UNIQUE (project_id, team_id)
);

CREATE INDEX idx_project_teams_team_project ON project_teams (team_id, project_id);
CREATE UNIQUE INDEX uq_project_teams_primary ON project_teams (project_id) WHERE is_primary;

-- Backfill: every existing project has exactly one team, which becomes the primary team.
INSERT INTO project_teams (project_id, team_id, is_primary)
SELECT p.id, p.team_id, TRUE
FROM projects p
WHERE p.team_id IS NOT NULL;
