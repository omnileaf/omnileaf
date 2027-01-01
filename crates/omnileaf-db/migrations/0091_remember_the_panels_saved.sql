CREATE TABLE saved_panel (
    place BLOB NOT NULL PRIMARY KEY CHECK (length(place) = 32),
    name TEXT NOT NULL CHECK (name != ''),
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0)
) STRICT, WITHOUT ROWID;
