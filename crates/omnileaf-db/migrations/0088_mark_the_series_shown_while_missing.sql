DROP TRIGGER library_root_reach_after_change;

DROP TRIGGER book_file_reach_after_insert;

DROP TRIGGER book_file_reach_after_delete;

DROP TRIGGER book_file_reach_after_move;

DROP TRIGGER book_reach_after_move;

DROP TRIGGER book_reach_after_delete;

DROP VIEW series_file_reach;

ALTER TABLE series ADD COLUMN is_shown_while_missing INTEGER NOT NULL DEFAULT 0
    CHECK (is_shown_while_missing IN (0, 1));

CREATE VIEW library_root_reach AS
SELECT id AS root_id,
    CASE WHEN unavailable_since_ms IS NULL THEN 2 ELSE shows_while_missing END AS reach
FROM library_root;

CREATE VIEW series_file_reach AS
SELECT book.series_local_id AS series_local_id, book_file.book_id AS book_id,
    book_file.id AS file_id, book_file.root_id AS root_id, library_root_reach.reach AS reach
FROM book_file
JOIN book ON book.id = book_file.book_id
JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id;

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

CREATE TRIGGER library_root_reach_before_delete BEFORE DELETE ON library_root BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) IS 0, max(reach) IS 1 FROM series_file_reach
        WHERE series_local_id = series.local_id AND root_id <> old.id
    )
    WHERE local_id IN (
        SELECT book.series_local_id FROM book_file
        JOIN book ON book.id = book_file.book_id
        WHERE book_file.root_id = old.id
    )
        AND (SELECT reach FROM library_root_reach WHERE root_id = old.id) = CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            ELSE 2
        END
        AND NOT EXISTS (
            SELECT 1 FROM series_file_reach
            WHERE series_local_id = series.local_id AND root_id <> old.id
                AND reach = (SELECT reach FROM library_root_reach WHERE root_id = old.id)
        );
END;

CREATE TRIGGER book_file_reach_after_insert AFTER INSERT ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) = 0, max(reach) = 1 FROM library_root_reach WHERE root_id = new.root_id
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = new.book_id)
        AND (SELECT max(reach) FROM library_root_reach WHERE root_id = new.root_id) > CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            WHEN EXISTS (
                SELECT 1 FROM series_file_reach
                WHERE series_local_id = series.local_id AND file_id <> new.id
            ) THEN 2
            ELSE -1
        END;
END;

CREATE TRIGGER book_file_reach_after_delete AFTER DELETE ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) IS 0, max(reach) IS 1 FROM series_file_reach
        WHERE series_local_id = series.local_id
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = old.book_id)
        AND (SELECT reach FROM library_root_reach WHERE root_id = old.root_id) = CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            ELSE 2
        END
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms DESC, id DESC LIMIT 4
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) > (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms, id LIMIT 16
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms DESC, id DESC LIMIT 64
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM book AS later
            CROSS JOIN book_file ON book_file.book_id = later.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE later.series_local_id = series.local_id
                AND (later.added_at_ms, later.id) > (
                    SELECT added_at_ms, id FROM book WHERE id = old.book_id
                )
                AND reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM series_file_reach
            WHERE series_local_id = series.local_id
                AND reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        );
END;

CREATE TRIGGER book_file_reach_after_move AFTER UPDATE OF root_id, book_id ON book_file BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) IS 0, max(reach) IS 1 FROM series_file_reach
        WHERE series_local_id = series.local_id
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = old.book_id)
        AND (SELECT reach FROM library_root_reach WHERE root_id = old.root_id) = CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            ELSE 2
        END
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms DESC, id DESC LIMIT 4
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) > (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms, id LIMIT 16
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (
                        SELECT added_at_ms, id FROM book WHERE id = old.book_id
                    )
                ORDER BY added_at_ms DESC, id DESC LIMIT 64
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM book AS later
            CROSS JOIN book_file ON book_file.book_id = later.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE later.series_local_id = series.local_id
                AND (later.added_at_ms, later.id) > (
                    SELECT added_at_ms, id FROM book WHERE id = old.book_id
                )
                AND reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM series_file_reach
            WHERE series_local_id = series.local_id
                AND reach = (SELECT reach FROM library_root_reach WHERE root_id = old.root_id)
        );
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) = 0, max(reach) = 1 FROM library_root_reach WHERE root_id = new.root_id
    )
    WHERE local_id = (SELECT series_local_id FROM book WHERE id = new.book_id)
        AND (SELECT max(reach) FROM library_root_reach WHERE root_id = new.root_id) > CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            WHEN EXISTS (
                SELECT 1 FROM series_file_reach
                WHERE series_local_id = series.local_id AND file_id <> new.id
            ) THEN 2
            ELSE -1
        END;
END;

CREATE TRIGGER book_reach_after_move AFTER UPDATE OF series_local_id ON book BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) IS 0, max(reach) IS 1 FROM series_file_reach
        WHERE series_local_id = series.local_id
    )
    WHERE local_id = old.series_local_id
        AND (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id) = CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            ELSE 2
        END
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (new.added_at_ms, new.id)
                ORDER BY added_at_ms DESC, id DESC LIMIT 4
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) > (new.added_at_ms, new.id)
                ORDER BY added_at_ms, id LIMIT 16
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (new.added_at_ms, new.id)
                ORDER BY added_at_ms DESC, id DESC LIMIT 64
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM book AS later
            CROSS JOIN book_file ON book_file.book_id = later.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE later.series_local_id = series.local_id
                AND (later.added_at_ms, later.id) > (new.added_at_ms, new.id)
                AND reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM series_file_reach
            WHERE series_local_id = series.local_id
                AND reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id)
        );
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) = 0, max(reach) = 1 FROM series_file_reach WHERE book_id = new.id
    )
    WHERE local_id = new.series_local_id
        AND (SELECT max(reach) FROM series_file_reach WHERE book_id = new.id) > CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            WHEN EXISTS (
                SELECT 1 FROM series_file_reach
                WHERE series_local_id = series.local_id AND book_id <> new.id
            ) THEN 2
            ELSE -1
        END;
END;

CREATE TRIGGER book_reach_before_delete BEFORE DELETE ON book BEGIN
    UPDATE series SET (is_out_of_reach, is_shown_while_missing) = (
        SELECT max(reach) IS 0, max(reach) IS 1 FROM series_file_reach
        WHERE series_local_id = series.local_id AND book_id <> old.id
    )
    WHERE local_id = old.series_local_id
        AND (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id) = CASE
            WHEN is_out_of_reach THEN 0
            WHEN is_shown_while_missing THEN 1
            ELSE 2
        END
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (old.added_at_ms, old.id)
                ORDER BY added_at_ms DESC, id DESC LIMIT 4
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) > (old.added_at_ms, old.id)
                ORDER BY added_at_ms, id LIMIT 16
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT id FROM book
                WHERE series_local_id = series.local_id
                    AND (added_at_ms, id) < (old.added_at_ms, old.id)
                ORDER BY added_at_ms DESC, id DESC LIMIT 64
            ) AS beside
            CROSS JOIN book_file ON book_file.book_id = beside.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM book AS later
            CROSS JOIN book_file ON book_file.book_id = later.id
            JOIN library_root_reach ON library_root_reach.root_id = book_file.root_id
            WHERE later.series_local_id = series.local_id
                AND (later.added_at_ms, later.id) > (old.added_at_ms, old.id)
                AND reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id)
        )
        AND NOT EXISTS (
            SELECT 1 FROM series_file_reach
            WHERE series_local_id = series.local_id AND book_id <> old.id
                AND reach = (SELECT max(reach) FROM series_file_reach WHERE book_id = old.id)
        );
END;
