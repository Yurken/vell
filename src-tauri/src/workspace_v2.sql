-- Header contains settings, active project and project order only.
ALTER TABLE workspace ADD COLUMN partitioned INTEGER NOT NULL DEFAULT 0;
CREATE TABLE project_rows (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    expected INTEGER NOT NULL,
    body TEXT NOT NULL CHECK (json_type(body) = 'object')
) WITHOUT ROWID;
CREATE TABLE project_views (
    project_id TEXT PRIMARY KEY REFERENCES project_rows(id) ON DELETE CASCADE,
    layout TEXT NOT NULL CHECK (json_type(layout) = 'object')
) WITHOUT ROWID;
CREATE TABLE workspace_blobs (
    digest TEXT PRIMARY KEY CHECK (length(digest) = 64),
    content BLOB NOT NULL
) WITHOUT ROWID;
CREATE TABLE project_blobs (
    project_id TEXT NOT NULL REFERENCES project_rows(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    pointer TEXT NOT NULL,
    digest TEXT NOT NULL REFERENCES workspace_blobs(digest),
    PRIMARY KEY(project_id, pointer)
) WITHOUT ROWID;
CREATE INDEX by_blob ON project_blobs(digest);
PRAGMA user_version = 2;

-- A running 0.34 process may still hold a connection and use its previous SQL.
-- Do not let a full document replace a v2 header after a live upgrade.
CREATE TRIGGER protect_workspace_header BEFORE UPDATE OF data, partitioned ON workspace
WHEN (NEW.partitioned=0 AND (OLD.partitioned=1 OR json_extract(NEW.data,'$.schema')=1))
OR (NEW.partitioned=1 AND (
    json_type(NEW.data,'$.projects') IS NOT 'array'
    OR EXISTS(SELECT 1 FROM json_each(NEW.data,'$.projects') WHERE type!='text')
    OR NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.projects') WHERE value=json_extract(NEW.data,'$.active'))
))
BEGIN
    SELECT RAISE(ABORT,'workspace_conflict');
END;
