DROP TRIGGER library_root_reach_after_change;

DROP TRIGGER book_file_reach_after_insert;

DROP TRIGGER book_file_reach_after_delete;

DROP TRIGGER book_file_reach_after_move;

DROP TRIGGER book_reach_after_move;

DROP TRIGGER book_reach_after_delete;

DROP VIEW series_file_reach;

ALTER TABLE series ADD COLUMN is_shown_while_missing INTEGER NOT NULL DEFAULT 0
    CHECK (is_shown_while_missing IN (0, 1));

CREATE VIEW series_file_reach AS
SELECT book.series_local_id AS series_local_id,
    CASE
        WHEN library_root.unavailable_since_ms IS NULL THEN 2
        ELSE library_root.shows_while_missing
    END AS reach
FROM book_file
JOIN book ON book.id = book_file.book_id
JOIN library_root ON library_root.id = book_file.root_id;

UPDATE series SET is_shown_while_missing = 1
WHERE local_id IN (
    SELECT book.series_local_id FROM library_root
    CROSS JOIN book_file ON book_file.root_id = library_root.id
    CROSS JOIN book ON book.id = book_file.book_id
    WHERE library_root.unavailable_since_ms IS NOT NULL AND library_root.shows_while_missing
)
AND NOT EXISTS (
    SELECT 1 FROM series_file_reach
    WHERE series_local_id = series.local_id AND reach = 2
);

CREATE INDEX series_shown_while_missing ON series (id) WHERE is_shown_while_missing;

CREATE TRIGGER library_root_reach_while_missing
AFTER UPDATE OF unavailable_since_ms, shows_while_missing ON library_root
WHEN new.unavailable_since_ms IS NOT NULL
    AND (
        old.unavailable_since_ms IS NULL
        OR old.shows_while_missing IS NOT new.shows_while_missing
    )
BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) = 0, max(reach) = 1 FROM series_file_reach
        WHERE series_local_id = series.local_id
    )
    WHERE local_id IN (
        SELECT book.series_local_id FROM book_file
        JOIN book ON book.id = book_file.book_id
        WHERE book_file.root_id = new.id
    );
END;

CREATE TRIGGER library_root_reach_after_return
AFTER UPDATE OF unavailable_since_ms ON library_root
WHEN new.unavailable_since_ms IS NULL AND old.unavailable_since_ms IS NOT NULL
BEGIN
    UPDATE series SET is_out_of_reach = 0, is_shown_while_missing = 0
    WHERE (is_out_of_reach OR is_shown_while_missing)
        AND local_id IN (
            SELECT book.series_local_id FROM book_file
            JOIN book ON book.id = book_file.book_id
            WHERE book_file.root_id = new.id
        );
END;

CREATE TRIGGER book_file_reach_after_insert AFTER INSERT ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        WITH furthest (reach) AS MATERIALIZED (
            SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 2
                ) THEN 2
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 1
                ) THEN 1
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id
                ) THEN 0
            END
        )
        SELECT reach IS 0, reach IS 1 FROM furthest
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = new.book_id);
END;

CREATE TRIGGER book_file_reach_after_delete AFTER DELETE ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        WITH furthest (reach) AS MATERIALIZED (
            SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 2
                ) THEN 2
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 1
                ) THEN 1
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id
                ) THEN 0
            END
        )
        SELECT reach IS 0, reach IS 1 FROM furthest
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = old.book_id);
END;

CREATE TRIGGER book_file_reach_after_move AFTER UPDATE OF root_id, book_id ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        WITH furthest (reach) AS MATERIALIZED (
            SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 2
                ) THEN 2
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 1
                ) THEN 1
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id
                ) THEN 0
            END
        )
        SELECT reach IS 0, reach IS 1 FROM furthest
    )
    WHERE local_id IN (
        SELECT series_local_id FROM book WHERE id IN (old.book_id, new.book_id)
    );
END;

CREATE TRIGGER book_reach_after_move AFTER UPDATE OF series_local_id ON book BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        WITH furthest (reach) AS MATERIALIZED (
            SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 2
                ) THEN 2
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 1
                ) THEN 1
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id
                ) THEN 0
            END
        )
        SELECT reach IS 0, reach IS 1 FROM furthest
    )
    WHERE local_id IN (old.series_local_id, new.series_local_id);
END;

CREATE TRIGGER book_reach_after_delete AFTER DELETE ON book BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        WITH furthest (reach) AS MATERIALIZED (
            SELECT CASE
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 2
                ) THEN 2
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id AND reach = 1
                ) THEN 1
                WHEN EXISTS (
                    SELECT 1 FROM series_file_reach
                    WHERE series_local_id = series.local_id
                ) THEN 0
            END
        )
        SELECT reach IS 0, reach IS 1 FROM furthest
    )
    WHERE local_id = old.series_local_id;
END;
