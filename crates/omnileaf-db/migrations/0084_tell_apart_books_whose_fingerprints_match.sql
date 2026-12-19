ALTER TABLE book ADD COLUMN pages_digest BLOB CHECK (pages_digest IS NULL OR length(pages_digest) = 32);

ALTER TABLE book_file ADD COLUMN pages_digest BLOB
    CHECK (pages_digest IS NULL OR length(pages_digest) = 32);

ALTER TABLE book_file ADD COLUMN pages_digest_rev INTEGER
    CHECK (pages_digest_rev IS NULL OR pages_digest_rev >= 1);

ALTER TABLE book_file ADD COLUMN pages_unsettled INTEGER NOT NULL DEFAULT 0
    CHECK (pages_unsettled IN (0, 1));

CREATE INDEX book_file_unsettled ON book_file (root_id, location, book_id)
    WHERE pages_unsettled = 1;

CREATE INDEX book_by_digested_content ON book (content_fp) WHERE pages_digest IS NOT NULL;

CREATE TABLE kept_book_pages (
    book_id BLOB NOT NULL PRIMARY KEY CHECK (length(book_id) = 16),
    content_fp BLOB NOT NULL CHECK (length(content_fp) = 32),
    pages_digest BLOB NOT NULL CHECK (length(pages_digest) = 32)
) STRICT, WITHOUT ROWID;

CREATE INDEX kept_book_pages_by_content ON kept_book_pages (content_fp);

CREATE TRIGGER book_pages_kept_after_delete AFTER DELETE ON book
WHEN old.pages_digest IS NOT NULL AND old.content_fp IS NOT NULL
BEGIN
    INSERT INTO kept_book_pages (book_id, content_fp, pages_digest)
        VALUES (old.id, old.content_fp, old.pages_digest)
        ON CONFLICT (book_id) DO UPDATE SET
            content_fp = excluded.content_fp,
            pages_digest = excluded.pages_digest;
END;
