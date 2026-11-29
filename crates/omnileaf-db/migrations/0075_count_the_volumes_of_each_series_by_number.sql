DROP TRIGGER book_kind_counted_after_insert;
DROP TRIGGER book_kind_counted_out_after_delete;
DROP TRIGGER book_kind_counted_again_after_update;

ALTER TABLE series RENAME COLUMN volume_books TO volume_count;

CREATE TRIGGER book_kind_counted_after_insert AFTER INSERT ON book
WHEN new.kind IS 'chapter'
BEGIN
    UPDATE series SET chapter_books = chapter_books + 1 WHERE local_id = new.series_local_id;
END;

CREATE TRIGGER book_kind_counted_out_after_delete AFTER DELETE ON book
WHEN old.kind IS 'chapter'
BEGIN
    UPDATE series SET chapter_books = chapter_books - 1 WHERE local_id = old.series_local_id;
END;

CREATE TRIGGER book_kind_counted_again_after_update AFTER UPDATE OF kind, series_local_id ON book
WHEN old.kind IS NOT new.kind OR old.series_local_id != new.series_local_id
BEGIN
    UPDATE series SET chapter_books = chapter_books - 1
    WHERE local_id = old.series_local_id AND old.kind IS 'chapter';
    UPDATE series SET chapter_books = chapter_books + 1
    WHERE local_id = new.series_local_id AND new.kind IS 'chapter';
END;

CREATE TABLE series_volumes_pending (
    series_local_id INTEGER PRIMARY KEY
) STRICT, WITHOUT ROWID;

CREATE TRIGGER book_volumes_pending_after_insert AFTER INSERT ON book
WHEN new.kind IN ('volume', 'chapter')
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (new.series_local_id) ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER book_volumes_pending_after_delete AFTER DELETE ON book
WHEN old.kind IN ('volume', 'chapter')
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (old.series_local_id) ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER book_volumes_pending_after_update
AFTER UPDATE OF kind, first_number, last_number, volume_number, series_local_id ON book
WHEN old.kind IN ('volume', 'chapter') OR new.kind IN ('volume', 'chapter')
BEGIN
    INSERT INTO series_volumes_pending (series_local_id) VALUES (old.series_local_id) ON CONFLICT DO NOTHING;
    INSERT INTO series_volumes_pending (series_local_id) VALUES (new.series_local_id) ON CONFLICT DO NOTHING;
END;

INSERT INTO series_volumes_pending (series_local_id)
SELECT DISTINCT series_local_id FROM book WHERE kind IN ('volume', 'chapter');
