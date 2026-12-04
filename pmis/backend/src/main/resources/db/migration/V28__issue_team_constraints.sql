-- M0: clean invalid development data and enforce issue-team constraints.
-- Development data only; violating rows are deleted on purpose (see spec v0.5 §5).

-- 1. Team is mandatory for every issue.
DELETE FROM issues WHERE team_id IS NULL;

-- 2. An issue without a team number cannot be addressed.
DELETE FROM issues WHERE team_issue_number IS NULL;

-- 3. Keep only the oldest issue for duplicated (team_id, team_issue_number) pairs.
DELETE FROM issues a
USING issues b
WHERE a.team_id = b.team_id
  AND a.team_issue_number = b.team_issue_number
  AND a.id > b.id;

-- 4. Drop historical rows whose team contradicts the project's team.
DELETE FROM issues i
USING projects p
WHERE i.project_id = p.id
  AND i.team_id <> p.team_id;

-- 5. Keep counters ahead of the highest existing number (never move backwards).
INSERT INTO team_issue_counter (team_id, next_issue_number)
SELECT team_id, MAX(team_issue_number) + 1
FROM issues
GROUP BY team_id
ON CONFLICT (team_id) DO UPDATE
SET next_issue_number = GREATEST(team_issue_counter.next_issue_number, EXCLUDED.next_issue_number);

-- 6. Enforce required fields.
ALTER TABLE issues ALTER COLUMN team_id SET NOT NULL;
ALTER TABLE issues ALTER COLUMN team_issue_number SET NOT NULL;

-- 7. One issue number per team.
ALTER TABLE issues ADD CONSTRAINT uq_issues_team_issue_number UNIQUE (team_id, team_issue_number);

-- 8. Optimistic locking for concurrent edits.
ALTER TABLE issues ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
