CREATE TABLE series_earlier (
    id INTEGER PRIMARY KEY,
    series_id BLOB NOT NULL CHECK (length(series_id) = 16),
    earlier_id BLOB NOT NULL CHECK (length(earlier_id) = 16),
    took_over INTEGER NOT NULL CHECK (took_over IN (0, 1)),
    UNIQUE (series_id, earlier_id)
) STRICT;

CREATE INDEX series_earlier_by_earlier ON series_earlier (earlier_id);

CREATE TRIGGER series_earlier_after_series_delete AFTER DELETE ON series BEGIN
    DELETE FROM series_earlier
    WHERE (series_id = old.id OR earlier_id = old.id)
        AND NOT EXISTS (
            SELECT 1 FROM series WHERE id IN (series_earlier.series_id, series_earlier.earlier_id)
        );
END;

CREATE TRIGGER series_earlier_after_series_refill AFTER UPDATE OF book_count ON series
WHEN old.book_count = 0 AND new.book_count > 0
BEGIN
    DELETE FROM series_earlier
    WHERE took_over = 1
        AND series_id IN (
            SELECT later.series_id FROM series_earlier AS later
            WHERE later.earlier_id = new.id AND later.took_over = 1
        )
        AND earlier_id IN (
            SELECT before.earlier_id FROM series_earlier AS before
            WHERE before.series_id = new.id AND before.took_over = 1
        );
    DELETE FROM series_earlier WHERE earlier_id = new.id;
END;
