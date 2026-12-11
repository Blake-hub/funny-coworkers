-- Restore the issue_link table (originally introduced by an interrupted migration)
-- and allow sub-issue links in addition to the existing relation types.

CREATE TABLE IF NOT EXISTS issue_link (
    id BIGSERIAL PRIMARY KEY,
    from_issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    to_issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    relation_type VARCHAR(20) NOT NULL,
    created_by BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT issue_link_check CHECK (from_issue_id <> to_issue_id),
    CONSTRAINT issue_link_from_issue_id_to_issue_id_relation_type_key
        UNIQUE (from_issue_id, to_issue_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_issue_link_from ON issue_link (from_issue_id);
CREATE INDEX IF NOT EXISTS idx_issue_link_to ON issue_link (to_issue_id);

ALTER TABLE issue_link DROP CONSTRAINT IF EXISTS issue_link_relation_type_check;
ALTER TABLE issue_link ADD CONSTRAINT issue_link_relation_type_check
    CHECK (relation_type IN ('RELATED', 'BLOCKED_BY', 'BLOCKS', 'DUPLICATE_OF', 'SUB_ISSUE'));
