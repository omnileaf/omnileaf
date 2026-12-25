CREATE VIEW series_chapter_title AS
SELECT
    (book.series_local_id << 32) | named.id AS place,
    book.id AS book_id,
    named.id AS title_id,
    named.title,
    book.title AS file_title
FROM book_title_search AS named
JOIN book ON book.id = named.book_id
WHERE named.kind = 'comic_info'
    AND named.id <= 0xffffffff
    AND book.series_local_id <= 0x7fffffff;

CREATE VIEW series_chapter_title_words AS
SELECT place, book_id, title_id, chapter_title_words(title, file_title) AS words
FROM series_chapter_title;

CREATE VIRTUAL TABLE series_chapter_title_fts USING fts5 (
    words,
    content = '',
    contentless_delete = 1,
    tokenize = 'trigram'
);

CREATE TABLE series_chapter_title_lines (
    place INTEGER PRIMARY KEY,
    lines TEXT NOT NULL
) STRICT;

CREATE TRIGGER chapter_title_becomes_findable
INSTEAD OF INSERT ON series_chapter_title_words
BEGIN
    INSERT INTO series_chapter_title_fts (rowid, words) VALUES (new.place, new.words);
    INSERT INTO series_chapter_title_lines (place, lines)
    VALUES (
        coalesce(
            (
                SELECT place + (octet_length(lines) >= 2048) FROM series_chapter_title_lines
                WHERE place BETWEEN new.place & ~0xffffffff AND new.place | 0xffffffff
                ORDER BY place DESC
                LIMIT 1
            ),
            new.place & ~0xffffffff
        ),
        char(10) || new.title_id || char(9) || new.words || char(10)
    )
    ON CONFLICT (place) DO UPDATE SET lines = lines || substr(excluded.lines, 2);
END;

CREATE TRIGGER chapter_title_stops_being_findable
INSTEAD OF DELETE ON series_chapter_title
BEGIN
    DELETE FROM series_chapter_title_fts WHERE rowid = old.place;
    UPDATE series_chapter_title_lines
    SET lines = substr(lines, 1, line.start) || substr(
        lines, line.start + 1 + instr(substr(lines, line.start + 1), char(10))
    )
    FROM (
        SELECT place AS held_at, instr(lines, char(10) || old.title_id || char(9)) AS start
        FROM series_chapter_title_lines
        WHERE place BETWEEN old.place & ~0xffffffff AND old.place | 0xffffffff
    ) AS line
    WHERE place = line.held_at AND line.start > 0;
    DELETE FROM series_chapter_title_lines
    WHERE place BETWEEN old.place & ~0xffffffff AND old.place | 0xffffffff
        AND lines = char(10);
END;

INSERT INTO series_chapter_title_words (place, book_id, title_id, words)
SELECT place, book_id, title_id, words FROM series_chapter_title_words
WHERE words IS NOT NULL
ORDER BY place;

CREATE TRIGGER series_findable_by_chapter_title_after_insert
AFTER INSERT ON book_title_search
WHEN new.kind = 'comic_info'
BEGIN
    INSERT INTO series_chapter_title_words (place, book_id, title_id, words)
    SELECT place, book_id, title_id, words FROM series_chapter_title_words
    WHERE book_id = new.book_id AND words IS NOT NULL;
END;

CREATE TRIGGER series_findable_by_chapter_title_again_after_retitle
AFTER UPDATE OF title ON book_title_search
WHEN new.kind = 'comic_info' AND old.title IS NOT new.title
BEGIN
    DELETE FROM series_chapter_title WHERE book_id = new.book_id;
    INSERT INTO series_chapter_title_words (place, book_id, title_id, words)
    SELECT place, book_id, title_id, words FROM series_chapter_title_words
    WHERE book_id = new.book_id AND words IS NOT NULL;
END;

CREATE TRIGGER series_findable_by_chapter_title_again_after_file_retitle
AFTER UPDATE OF title ON book
WHEN old.title IS NOT new.title
BEGIN
    DELETE FROM series_chapter_title WHERE book_id = new.id;
    INSERT INTO series_chapter_title_words (place, book_id, title_id, words)
    SELECT place, book_id, title_id, words FROM series_chapter_title_words
    WHERE book_id = new.id AND words IS NOT NULL;
END;

CREATE TRIGGER series_unfindable_by_chapter_title_before_delete
BEFORE DELETE ON book_title_search
WHEN old.kind = 'comic_info'
BEGIN
    DELETE FROM series_chapter_title WHERE book_id = old.book_id;
END;

CREATE TRIGGER book_unfindable_by_chapter_title_before_delete BEFORE DELETE ON book BEGIN
    DELETE FROM series_chapter_title WHERE book_id = old.id;
END;

CREATE TRIGGER book_carries_its_chapter_title_before_move
BEFORE UPDATE OF series_local_id ON book
WHEN old.series_local_id IS NOT new.series_local_id
BEGIN
    INSERT INTO series_chapter_title_words (place, book_id, title_id, words)
    SELECT (new.series_local_id << 32) | title_id, book_id, title_id, words
    FROM series_chapter_title_words
    WHERE book_id = old.id
        AND new.series_local_id <= 0x7fffffff
        AND EXISTS (SELECT 1 FROM series_chapter_title_fts WHERE rowid = place);
    DELETE FROM series_chapter_title WHERE book_id = old.id;
END;
