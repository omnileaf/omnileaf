CREATE TABLE book_ever_held (
    book_id BLOB NOT NULL PRIMARY KEY CHECK (length(book_id) = 16)
) STRICT, WITHOUT ROWID;

INSERT INTO book_ever_held (book_id)
    SELECT id FROM book
    UNION
    SELECT book_id FROM kept_book_pages
    UNION
    SELECT book_id FROM book_removed
    UNION
    SELECT book_id FROM book_state
    UNION
    SELECT book_id FROM book_bookmark;

CREATE TRIGGER book_ever_held_after_insert AFTER INSERT ON book
BEGIN
    INSERT INTO book_ever_held (book_id) VALUES (new.id) ON CONFLICT (book_id) DO NOTHING;
END;
