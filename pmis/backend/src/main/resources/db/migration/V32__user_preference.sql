-- M8: per-user preference for the last team used when creating issues.
CREATE TABLE user_preference (
    user_id BIGINT PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    last_team_id BIGINT REFERENCES team(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT now()
);
