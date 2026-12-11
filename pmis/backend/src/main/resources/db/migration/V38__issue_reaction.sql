-- Emoji reactions on issues.
CREATE TABLE issue_reaction (
    id BIGSERIAL PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    emoji VARCHAR(32) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_issue_reaction UNIQUE (issue_id, user_id, emoji)
);

CREATE INDEX idx_issue_reaction_issue ON issue_reaction (issue_id);
