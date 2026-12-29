-- Version 1 baseline. Storage::open upgrades this layout in the same transaction.
-- A workspace and its revision must always commit together.
CREATE TABLE workspace (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    data TEXT CHECK (data IS NULL OR (json_valid(data) AND json_type(data) = 'object'))
);
INSERT INTO workspace (id, revision) VALUES (1, 0);

-- No external path is recorded. Projects refer to immutable bytes by digest.
CREATE TABLE pdf (
    id TEXT PRIMARY KEY CHECK (length(id) = 64 AND id NOT GLOB '*[^a-f0-9]*'),
    bytes BLOB NOT NULL CHECK (length(bytes) BETWEEN 1 AND 134217728)
) WITHOUT ROWID;
PRAGMA user_version = 1;
