DROP TRIGGER book_kind_counted_after_insert;
DROP TRIGGER book_kind_counted_out_after_delete;
DROP TRIGGER book_kind_counted_again_after_update;

ALTER TABLE series RENAME COLUMN volume_books TO volume_count;

UPDATE series SET chapter_books = (
    SELECT count(*) FROM book
    WHERE book.series_local_id = series.local_id AND book.kind = 'chapter' AND book.volume_number IS NULL
)
WHERE EXISTS (
    SELECT 1 FROM book
    WHERE book.series_local_id = series.local_id AND book.kind = 'chapter' AND book.volume_number IS NOT NULL
);

CREATE TRIGGER book_kind_counted_after_insert AFTER INSERT ON book
WHEN new.kind IS 'chapter' AND new.volume_number IS NULL
BEGIN
    UPDATE series SET chapter_books = chapter_books + 1 WHERE local_id = new.series_local_id;
END;

CREATE TRIGGER book_kind_counted_out_after_delete AFTER DELETE ON book
WHEN old.kind IS 'chapter' AND old.volume_number IS NULL
BEGIN
    UPDATE series SET chapter_books = chapter_books - 1 WHERE local_id = old.series_local_id;
END;

CREATE TRIGGER book_kind_counted_again_after_update
AFTER UPDATE OF kind, volume_number, series_local_id ON book
WHEN old.kind IS NOT new.kind OR old.volume_number IS NOT new.volume_number
    OR old.series_local_id != new.series_local_id
BEGIN
    UPDATE series SET chapter_books = chapter_books - 1
    WHERE local_id = old.series_local_id AND old.kind IS 'chapter' AND old.volume_number IS NULL;
    UPDATE series SET chapter_books = chapter_books + 1
    WHERE local_id = new.series_local_id AND new.kind IS 'chapter' AND new.volume_number IS NULL;
END;

CREATE TABLE series_volumes_pending (
    series_local_id INTEGER PRIMARY KEY
) STRICT, WITHOUT ROWID;

CREATE TRIGGER book_volumes_pending_after_insert AFTER INSERT ON book
WHEN new.kind = 'volume' OR (new.kind = 'chapter' AND new.volume_number IS NOT NULL)
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (new.series_local_id) ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER book_volumes_pending_after_delete AFTER DELETE ON book
WHEN old.kind = 'volume' OR (old.kind = 'chapter' AND old.volume_number IS NOT NULL)
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (old.series_local_id) ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER book_volumes_pending_after_update
AFTER UPDATE OF kind, first_number, last_number, volume_number, series_local_id ON book
WHEN old.kind = 'volume' OR (old.kind = 'chapter' AND old.volume_number IS NOT NULL)
    OR new.kind = 'volume' OR (new.kind = 'chapter' AND new.volume_number IS NOT NULL)
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (old.series_local_id)
    ON CONFLICT DO NOTHING;
    INSERT INTO series_volumes_pending (series_local_id) VALUES (new.series_local_id)
    ON CONFLICT DO NOTHING;
END;

INSERT INTO series_volumes_pending (series_local_id)
SELECT DISTINCT series_local_id FROM book
WHERE kind = 'volume' OR (kind = 'chapter' AND volume_number IS NOT NULL);
