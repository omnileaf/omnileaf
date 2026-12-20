CREATE TABLE stand_in (
    kind TEXT NOT NULL CHECK (
        kind IN ('series', 'person', 'folder', 'file', 'tag', 'category', 'server')
    ),
    name TEXT NOT NULL CHECK (name != ''),
    number INTEGER NOT NULL CHECK (number > 0),
    PRIMARY KEY (kind, name),
    UNIQUE (kind, number)
) STRICT, WITHOUT ROWID;

CREATE TABLE stand_in_last_number (
    kind TEXT NOT NULL PRIMARY KEY,
    number INTEGER NOT NULL CHECK (number > 0)
) STRICT, WITHOUT ROWID;

CREATE TABLE stand_in_prune (
    only INTEGER NOT NULL PRIMARY KEY CHECK (only = 1),
    is_due INTEGER NOT NULL CHECK (is_due IN (0, 1))
) STRICT;

INSERT INTO stand_in_prune (only, is_due) VALUES (1, 0);

INSERT INTO stand_in (kind, name, number)
    SELECT 'series', lower(substr(hex(id), 1, 8) || '-' || substr(hex(id), 9, 4) || '-' || substr(hex(id), 13, 4) || '-'
        || substr(hex(id), 17, 4) || '-' || substr(hex(id), 21)), row_number() OVER (ORDER BY random())
    FROM series;

INSERT INTO stand_in_last_number (kind, number)
    SELECT 'series', max(number) FROM stand_in WHERE kind = 'series' HAVING count(*) > 0;

CREATE TRIGGER stand_ins_pruned_after_library_root_delete AFTER DELETE ON library_root BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_library_root_share_delete AFTER DELETE ON library_root_share BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_series_folder_delete AFTER DELETE ON series_folder BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_book_file_delete AFTER DELETE ON book_file BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_series_delete AFTER DELETE ON series BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_series_person_delete AFTER DELETE ON series_person BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_book_person_delete AFTER DELETE ON book_person BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_series_tag_delete AFTER DELETE ON series_tag BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_book_tag_delete AFTER DELETE ON book_tag BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_label_tag_delete AFTER DELETE ON label_tag BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_category_delete AFTER DELETE ON category BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_library_root_location_update AFTER UPDATE OF location ON library_root BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_series_folder_location_update AFTER UPDATE OF location ON series_folder BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_book_file_location_update AFTER UPDATE OF location ON book_file BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_label_tag_name_update AFTER UPDATE OF name ON label_tag BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;

CREATE TRIGGER stand_ins_pruned_after_library_root_share_address_update
AFTER UPDATE OF address ON library_root_share BEGIN
    UPDATE stand_in_prune SET is_due = 1 WHERE is_due = 0;
END;
