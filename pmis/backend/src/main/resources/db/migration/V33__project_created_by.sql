-- M10: track the project creator so "my projects" can use a personal scope
-- (leader ∪ creator ∪ member). Existing rows were created before this column
-- existed, so the leader is used as the best available backfill value.

ALTER TABLE projects ADD COLUMN created_by BIGINT REFERENCES app_user(id);
UPDATE projects SET created_by = leader_id WHERE created_by IS NULL;
CREATE INDEX idx_projects_created_by ON projects (created_by);
