ALTER TABLE book_file ADD COLUMN rename_eligible INTEGER NOT NULL DEFAULT 1
    CHECK (rename_eligible IN (0, 1));

UPDATE book_file SET rename_eligible = 0
    WHERE root_id IN (SELECT id FROM library_root
        WHERE looks_empty = 1 OR unavailable_since_ms IS NOT NULL);
