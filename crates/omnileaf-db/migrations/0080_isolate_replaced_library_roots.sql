ALTER TABLE library_root ADD COLUMN was_replaced INTEGER NOT NULL DEFAULT 0
    CHECK (was_replaced IN (0, 1));

ALTER TABLE series_folder ADD COLUMN replacement_pending INTEGER NOT NULL DEFAULT 0
    CHECK (replacement_pending IN (0, 1));

CREATE TABLE root_replacement_series (
    root_id INTEGER NOT NULL REFERENCES library_root (id) ON DELETE CASCADE,
    former_id BLOB NOT NULL CHECK (length(former_id) = 16),
    replacement_id BLOB CHECK (length(replacement_id) = 16),
    PRIMARY KEY (root_id, former_id)
) STRICT, WITHOUT ROWID;
