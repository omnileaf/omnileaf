ALTER TABLE book ADD COLUMN pages_digest BLOB CHECK (pages_digest IS NULL OR length(pages_digest) = 32);

ALTER TABLE book_file ADD COLUMN pages_digest BLOB
    CHECK (pages_digest IS NULL OR length(pages_digest) = 32);

ALTER TABLE book_file ADD COLUMN pages_digest_rev INTEGER
    CHECK (pages_digest_rev IS NULL OR pages_digest_rev >= 1);

CREATE TABLE removed_book_pages (
    book_id BLOB NOT NULL PRIMARY KEY CHECK (length(book_id) = 16),
    pages_digest BLOB NOT NULL CHECK (length(pages_digest) = 32)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER removed_book_pages_kept_after_book_delete AFTER DELETE ON book
WHEN old.pages_digest IS NOT NULL AND EXISTS (SELECT 1 FROM book_removed WHERE book_id = old.id)
BEGIN
    INSERT INTO removed_book_pages (book_id, pages_digest) VALUES (old.id, old.pages_digest)
        ON CONFLICT (book_id) DO UPDATE SET pages_digest = excluded.pages_digest;
END;
