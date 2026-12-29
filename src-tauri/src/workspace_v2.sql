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
