CREATE VIEW series_chapter_title AS
SELECT
    (book.series_local_id << 32) | named.id AS place,
    book.id AS book_id,
    named.id AS title_id,
    named.title
FROM book_title_search AS named
JOIN book ON book.id = named.book_id
WHERE named.kind = 'comic_info'
    AND named.id <= 0xffffffff
    AND book.series_local_id <= 0x7fffffff;

CREATE VIRTUAL TABLE series_chapter_title_fts USING fts5 (
    title,
    content = '',
    contentless_delete = 1,
    tokenize = 'trigram'
);

INSERT INTO series_chapter_title_fts (rowid, title)
SELECT place, title FROM series_chapter_title
WHERE says_more_than_a_number(title)
ORDER BY place;

CREATE TRIGGER series_findable_by_chapter_title_after_insert
AFTER INSERT ON book_title_search
WHEN new.kind = 'comic_info'
BEGIN
    INSERT INTO series_chapter_title_fts (rowid, title)
    SELECT place, title FROM series_chapter_title
    WHERE book_id = new.book_id AND says_more_than_a_number(title);
END;

CREATE TRIGGER series_findable_by_chapter_title_again_after_retitle
AFTER UPDATE OF title ON book_title_search
WHEN new.kind = 'comic_info' AND old.title IS NOT new.title
BEGIN
    DELETE FROM series_chapter_title_fts WHERE rowid IN (
        SELECT place FROM series_chapter_title WHERE book_id = new.book_id
    );
    INSERT INTO series_chapter_title_fts (rowid, title)
    SELECT place, title FROM series_chapter_title
    WHERE book_id = new.book_id AND says_more_than_a_number(title);
END;

CREATE TRIGGER series_unfindable_by_chapter_title_before_delete
BEFORE DELETE ON book_title_search
WHEN old.kind = 'comic_info'
BEGIN
    DELETE FROM series_chapter_title_fts WHERE rowid IN (
        SELECT place FROM series_chapter_title WHERE book_id = old.book_id
    );
END;

CREATE TRIGGER book_unfindable_by_chapter_title_before_delete BEFORE DELETE ON book BEGIN
    DELETE FROM series_chapter_title_fts WHERE rowid IN (
        SELECT place FROM series_chapter_title WHERE book_id = old.id
    );
END;

CREATE TRIGGER book_carries_its_chapter_title_before_move
BEFORE UPDATE OF series_local_id ON book
WHEN old.series_local_id IS NOT new.series_local_id
BEGIN
    INSERT INTO series_chapter_title_fts (rowid, title)
    SELECT (new.series_local_id << 32) | title_id, title FROM series_chapter_title
    WHERE book_id = old.id
        AND new.series_local_id <= 0x7fffffff
        AND EXISTS (SELECT 1 FROM series_chapter_title_fts WHERE rowid = place);
    DELETE FROM series_chapter_title_fts WHERE rowid IN (
        SELECT place FROM series_chapter_title WHERE book_id = old.id
    );
END;
