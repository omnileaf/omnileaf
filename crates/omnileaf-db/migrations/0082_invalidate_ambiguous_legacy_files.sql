CREATE TEMP TABLE legacy_book_revision (book_id BLOB PRIMARY KEY, next_rev INTEGER NOT NULL)
    STRICT, WITHOUT ROWID;

INSERT INTO legacy_book_revision (book_id, next_rev)
    SELECT book_id, max(rev) + 1 FROM book_file
    WHERE book_id IN (
        SELECT file.book_id FROM book_file AS file
        JOIN library_root AS root ON root.id = file.root_id
        WHERE file.rename_eligible = 0 AND root.was_replaced = 0
    )
    GROUP BY book_id;

UPDATE book_file SET rev = legacy.next_rev
    FROM legacy_book_revision AS legacy WHERE book_file.book_id = legacy.book_id;

DROP TABLE legacy_book_revision;

DELETE FROM root_replacement_file
    WHERE root_id IN (SELECT id FROM library_root WHERE was_replaced = 0);
