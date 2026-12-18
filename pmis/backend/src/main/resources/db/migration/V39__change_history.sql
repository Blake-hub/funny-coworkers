-- Unified change history for issues, projects and wiki pages.
-- change_log stores one row per changed field (or lifecycle action such as
-- CREATE/DELETE/PUBLISH). content_version keeps snapshots of large text
-- fields so the UI can open the exact content of a historical revision.

CREATE TABLE change_log (
    id BIGSERIAL PRIMARY KEY,
    entity_type VARCHAR(20) NOT NULL,
    entity_id BIGINT NOT NULL,
    action VARCHAR(20) NOT NULL,
    field_name VARCHAR(100),
    old_value TEXT,
    new_value TEXT,
    old_display TEXT,
    new_display TEXT,
    version_id BIGINT,
    changed_by BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    changed_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_change_log_entity ON change_log (entity_type, entity_id, id DESC);
CREATE INDEX idx_change_log_version ON change_log (version_id);

CREATE TABLE content_version (
    id BIGSERIAL PRIMARY KEY,
    entity_type VARCHAR(20) NOT NULL,
    entity_id BIGINT NOT NULL,
    content_html TEXT,
    content_json TEXT,
    checksum VARCHAR(64) NOT NULL,
    created_by BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX idx_content_version_entity ON content_version (entity_type, entity_id, id DESC);

ALTER TABLE change_log
    ADD CONSTRAINT fk_change_log_version
    FOREIGN KEY (version_id) REFERENCES content_version(id) ON DELETE SET NULL;

-- Preserve the legacy issue history in the unified table before dropping it.
INSERT INTO change_log (entity_type, entity_id, action, field_name, old_value, new_value, changed_by, changed_at)
SELECT 'ISSUE', issue_id, 'UPDATE', field_changed, old_value, new_value, user_id, timestamp
FROM issue_change_log
ORDER BY id;

DROP TABLE issue_change_log;
