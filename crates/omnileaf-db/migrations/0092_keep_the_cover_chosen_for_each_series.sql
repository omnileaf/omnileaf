CREATE TABLE series_cover_picture (
    name BLOB NOT NULL PRIMARY KEY CHECK (length(name) = 16),
    jpeg BLOB NOT NULL CHECK (length(jpeg) BETWEEN 1 AND 1048576)
) STRICT;

CREATE TABLE series_cover (
    series_id BLOB NOT NULL PRIMARY KEY CHECK (length(series_id) = 16),
    picture BLOB NOT NULL CHECK (length(picture) = 16)
) STRICT, WITHOUT ROWID;

CREATE INDEX series_cover_by_picture ON series_cover (picture);

ALTER TABLE series ADD COLUMN chosen_cover BLOB CHECK (length(chosen_cover) = 16);

CREATE TRIGGER series_cover_shown_after_insert AFTER INSERT ON series_cover
WHEN EXISTS (SELECT 1 FROM series_cover_picture WHERE name = new.picture)
BEGIN
    UPDATE series SET chosen_cover = new.picture WHERE id = new.series_id;
END;

CREATE TRIGGER series_cover_taken_off_after_delete AFTER DELETE ON series_cover BEGIN
    UPDATE series SET chosen_cover = NULL
    WHERE id = old.series_id AND chosen_cover IS NOT NULL;
END;

CREATE TRIGGER series_cover_picture_shown_after_insert AFTER INSERT ON series_cover_picture BEGIN
    UPDATE series SET chosen_cover = new.name
    WHERE id IN (SELECT series_id FROM series_cover WHERE picture = new.name);
END;

CREATE TRIGGER series_takes_its_chosen_cover_after_insert AFTER INSERT ON series
WHEN EXISTS (
    SELECT 1 FROM series_cover
    JOIN series_cover_picture ON series_cover_picture.name = series_cover.picture
    WHERE series_cover.series_id = new.id
)
BEGIN
    UPDATE series SET chosen_cover = (
        SELECT picture FROM series_cover WHERE series_id = new.id
    )
    WHERE local_id = new.local_id;
END;
