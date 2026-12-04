-- M2: enforce team identifier format and case-insensitive uniqueness at the database level.
-- Application code normalizes identifiers to trimmed uppercase before writing.

CREATE UNIQUE INDEX uq_team_identifier_upper ON team (UPPER(identifier));

ALTER TABLE team
    ADD CONSTRAINT ck_team_identifier_format CHECK (identifier ~ '^[A-Z0-9]{2,10}$');
