-- M1: snapshot the team identifier on each issue and keep issue key history.
-- The snapshot protects historical issue numbers when a team is renamed later.

ALTER TABLE issues ADD COLUMN team_identifier_snapshot VARCHAR(50);

UPDATE issues i
SET team_identifier_snapshot = UPPER(t.identifier)
FROM team t
WHERE t.id = i.team_id;

ALTER TABLE issues ALTER COLUMN team_identifier_snapshot SET NOT NULL;

CREATE TABLE issue_keys (
    id BIGSERIAL PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES team(id),
    identifier VARCHAR(50) NOT NULL,
    number INTEGER NOT NULL,
    is_current BOOLEAN NOT NULL DEFAULT FALSE,
    valid_from TIMESTAMP NOT NULL DEFAULT now(),
    valid_to TIMESTAMP NULL,
    reason VARCHAR(30) NOT NULL,
    CONSTRAINT uq_issue_keys_identifier_number UNIQUE (identifier, number)
);

CREATE UNIQUE INDEX uq_issue_keys_current_issue ON issue_keys (issue_id) WHERE is_current;
CREATE INDEX idx_issue_keys_issue ON issue_keys (issue_id);

INSERT INTO issue_keys (issue_id, team_id, identifier, number, is_current, valid_from, reason)
SELECT i.id, i.team_id, i.team_identifier_snapshot, i.team_issue_number, TRUE,
       COALESCE(i.created_at, now()), 'BACKFILL'
FROM issues i;

-- Make sure every team has an initialized counter so first-time allocation is race free.
INSERT INTO team_issue_counter (team_id, next_issue_number)
SELECT t.id, 1 FROM team t
ON CONFLICT (team_id) DO NOTHING;

UPDATE team_issue_counter c
SET next_issue_number = GREATEST(
    c.next_issue_number,
    COALESCE((SELECT MAX(i.team_issue_number) + 1 FROM issues i WHERE i.team_id = c.team_id), 1)
);
