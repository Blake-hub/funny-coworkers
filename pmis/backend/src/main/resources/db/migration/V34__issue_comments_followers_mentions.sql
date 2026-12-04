-- M11: issue comments, followers, and normalized @mentions.
-- issue_comment has existed since V1 but was never written; V21 dropped its
-- foreign key to the legacy "issue" table, so it is re-pointed at "issues".

ALTER TABLE issue_comment ALTER COLUMN content TYPE TEXT;

ALTER TABLE issue_comment
    ADD CONSTRAINT fk_issue_comment_issue FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE;

CREATE INDEX idx_issue_comment_issue_created ON issue_comment (issue_id, created_at);
CREATE INDEX idx_issue_comment_user ON issue_comment (user_id);

CREATE TABLE issue_follower (
    id BIGSERIAL PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    CONSTRAINT uq_issue_follower UNIQUE (issue_id, user_id)
);

CREATE INDEX idx_issue_follower_user ON issue_follower (user_id);

CREATE TABLE issue_mention (
    id BIGSERIAL PRIMARY KEY,
    issue_id BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    source VARCHAR(20) NOT NULL,
    comment_id BIGINT REFERENCES issue_comment(id) ON DELETE CASCADE,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_issue_mention_user ON issue_mention (user_id);
CREATE INDEX idx_issue_mention_comment ON issue_mention (comment_id);
CREATE UNIQUE INDEX uq_issue_mention_description ON issue_mention (issue_id, user_id) WHERE source = 'DESCRIPTION';
CREATE UNIQUE INDEX uq_issue_mention_comment_user ON issue_mention (comment_id, user_id) WHERE source = 'COMMENT';

-- Backfill mentions already present in issue descriptions (Tiptap mention spans).
DO $$
DECLARE
    r RECORD;
    mention_user_id BIGINT;
BEGIN
    FOR r IN SELECT id, description FROM issues WHERE description IS NOT NULL LOOP
        FOR mention_user_id IN
            SELECT DISTINCT (m[1])::bigint
            FROM regexp_matches(r.description, '<span[^>]*data-type\s*=\s*["'']mention["''][^>]*data-id\s*=\s*["'']([0-9]+)["'']', 'gi') AS m
            UNION
            SELECT DISTINCT (m[1])::bigint
            FROM regexp_matches(r.description, '<span[^>]*data-id\s*=\s*["'']([0-9]+)["''][^>]*data-type\s*=\s*["'']mention["'']', 'gi') AS m
            UNION
            SELECT DISTINCT (m[1])::bigint
            FROM regexp_matches(r.description, '<span[^>]*class\s*=\s*["''][^"'']*mention[^"'']*["''][^>]*data-id\s*=\s*["'']([0-9]+)["'']', 'gi') AS m
        LOOP
            IF EXISTS (SELECT 1 FROM app_user u WHERE u.id = mention_user_id) THEN
                INSERT INTO issue_mention (issue_id, user_id, source, created_at)
                VALUES (r.id, mention_user_id, 'DESCRIPTION', now())
                ON CONFLICT DO NOTHING;
            END IF;
        END LOOP;
    END LOOP;
END $$;
