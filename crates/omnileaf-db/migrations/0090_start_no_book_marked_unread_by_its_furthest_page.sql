DROP TRIGGER book_state_counted_after_insert;
DROP TRIGGER book_state_counted_again_after_update;
DROP TRIGGER book_state_counted_out_after_delete;
DROP TRIGGER book_reading_counted_after_insert;
DROP TRIGGER book_reading_counted_out_after_delete;
DROP TRIGGER book_reading_counted_again_after_move;

ALTER TABLE book_state DROP COLUMN is_started;

ALTER TABLE book_state ADD COLUMN is_started INTEGER
    GENERATED ALWAYS AS (
        is_read IS 1 OR position_page IS NOT NULL
            OR (furthest_page IS NOT NULL AND is_read IS NOT 0)
    ) VIRTUAL;

CREATE TRIGGER book_state_counted_after_insert AFTER INSERT ON book_state BEGIN
    UPDATE series SET
        read_count = read_count + (new.is_read IS 1),
        started_count = started_count + new.is_started
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = new.book_id);
END;

CREATE TRIGGER book_state_counted_again_after_update AFTER UPDATE ON book_state
WHEN (old.is_read IS 1) IS NOT (new.is_read IS 1) OR old.is_started IS NOT new.is_started
    OR old.book_id IS NOT new.book_id
BEGIN
    UPDATE series SET
        read_count = read_count - (old.is_read IS 1),
        started_count = started_count - old.is_started
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = old.book_id);
    UPDATE series SET
        read_count = read_count + (new.is_read IS 1),
        started_count = started_count + new.is_started
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = new.book_id);
END;

CREATE TRIGGER book_state_counted_out_after_delete AFTER DELETE ON book_state BEGIN
    UPDATE series SET
        read_count = read_count - (old.is_read IS 1),
        started_count = started_count - old.is_started
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = old.book_id);
END;

CREATE TRIGGER book_reading_counted_after_insert AFTER INSERT ON book BEGIN
    UPDATE series SET
        read_count = read_count + (book_state.is_read IS 1),
        started_count = started_count + book_state.is_started
    FROM book_state
    WHERE book_state.book_id = new.id AND series.local_id = new.series_local_id;
END;

CREATE TRIGGER book_reading_counted_out_after_delete AFTER DELETE ON book BEGIN
    UPDATE series SET
        read_count = read_count - (book_state.is_read IS 1),
        started_count = started_count - book_state.is_started
    FROM book_state
    WHERE book_state.book_id = old.id AND series.local_id = old.series_local_id;
END;

CREATE TRIGGER book_reading_counted_again_after_move AFTER UPDATE OF series_local_id ON book BEGIN
    UPDATE series SET
        read_count = read_count - (book_state.is_read IS 1),
        started_count = started_count - book_state.is_started
    FROM book_state
    WHERE book_state.book_id = old.id AND series.local_id = old.series_local_id;
    UPDATE series SET
        read_count = read_count + (book_state.is_read IS 1),
        started_count = started_count + book_state.is_started
    FROM book_state
    WHERE book_state.book_id = new.id AND series.local_id = new.series_local_id;
END;

DROP VIEW book_left_to_read;

CREATE VIEW book_left_to_read AS
SELECT book.id AS book_id, book.series_local_id AS series_local_id,
    CASE
        WHEN book_state.is_read IS 1 OR book.page_count IS NULL THEN 0
        ELSE max(book.page_count - coalesce(
            book_state.position_page,
            CASE WHEN book_state.is_read IS NOT 0 THEN book_state.furthest_page END,
            0
        ), 0)
    END AS pages_left,
    (book_state.is_read IS NOT 1 AND book.page_count IS NULL) AS is_uncounted
FROM book
LEFT JOIN book_state ON book_state.book_id = book.id;

UPDATE series SET
    started_count = (
        SELECT count(*) FROM book JOIN book_state ON book_state.book_id = book.id
        WHERE book.series_local_id = series.local_id AND book_state.is_started
    ),
    pages_left = (
        SELECT sum(pages_left) FROM book_left_to_read WHERE series_local_id = series.local_id
    )
WHERE local_id IN (
    SELECT book.series_local_id FROM book_state JOIN book ON book.id = book_state.book_id
    WHERE book_state.is_read IS 0 AND book_state.position_page IS NULL
        AND book_state.furthest_page IS NOT NULL
);
