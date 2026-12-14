CREATE TABLE root_replacement_file (
    root_id INTEGER NOT NULL REFERENCES library_root (id) ON DELETE CASCADE,
    series_id BLOB NOT NULL CHECK (length(series_id) = 16),
    location BLOB NOT NULL,
    book_id BLOB NOT NULL CHECK (length(book_id) = 16),
    PRIMARY KEY (root_id, series_id, location)
) STRICT, WITHOUT ROWID;

INSERT INTO root_replacement_file (root_id, series_id, location, book_id)
    SELECT file.root_id, series.id, file.location, file.book_id
    FROM book_file AS file JOIN book ON book.id = file.book_id
    JOIN series ON series.local_id = book.series_local_id
    WHERE file.root_id IN (
        SELECT unseen.root_id FROM book_file AS unseen WHERE unseen.rename_eligible = 0
    );

UPDATE book_file SET rename_eligible = 0
    WHERE root_id IN (
        SELECT file.root_id FROM root_replacement_file AS file
        JOIN library_root AS root ON root.id = file.root_id
        WHERE root.was_replaced = 0
    );

UPDATE series_folder SET replacement_pending = 1
    WHERE root_id IN (
        SELECT file.root_id FROM root_replacement_file AS file
        JOIN library_root AS root ON root.id = file.root_id
        WHERE root.was_replaced = 0
    );

INSERT OR IGNORE INTO root_replacement_series (root_id, former_id)
    SELECT root_id, series_id FROM root_replacement_file
    UNION
    SELECT folder.root_id, series.id FROM series_folder AS folder
    JOIN series ON series.local_id = folder.series_local_id
    WHERE folder.replacement_pending = 1
    UNION
    SELECT place.root_id, series.id FROM series_emptied_place AS place
    JOIN series ON series.local_id = place.series_local_id
    WHERE place.root_id IN (SELECT root_id FROM root_replacement_file);
