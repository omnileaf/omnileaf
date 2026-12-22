CREATE TABLE book_bookmark_note (
    profile BLOB NOT NULL CHECK (length(profile) = 16),
    book_id BLOB NOT NULL CHECK (length(book_id) = 16),
    page INTEGER NOT NULL CHECK (page BETWEEN 0 AND 4294967295),
    note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 500 AND instr(note, char(0)) = 0),
    PRIMARY KEY (profile, book_id, page)
) STRICT, WITHOUT ROWID;
