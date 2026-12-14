ALTER TABLE library_root ADD COLUMN looks_empty INTEGER NOT NULL DEFAULT 0
    CHECK (looks_empty IN (0, 1));
