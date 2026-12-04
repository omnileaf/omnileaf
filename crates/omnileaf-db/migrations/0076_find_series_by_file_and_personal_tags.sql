ALTER TABLE search_name ADD COLUMN ascii_tag_name TEXT GENERATED ALWAYS AS (
    CASE
        WHEN length(CAST(name AS BLOB)) = length(name)
            AND name NOT GLOB '*[^ -~]*'
            AND name = trim(name)
            AND instr(name, '  ') = 0
        THEN lower(name)
    END
) VIRTUAL;

CREATE INDEX search_tag_by_ascii_name ON search_name (ascii_tag_name, name) WHERE kind = 'tag';
CREATE INDEX label_tag_by_name ON label_tag (name, tag_id);

INSERT INTO search_name (kind, name)
SELECT DISTINCT 'tag', label_tag.name FROM label_tag
WHERE NOT EXISTS (
    SELECT 1 FROM search_name WHERE kind = 'tag' AND name = label_tag.name
);

DROP TRIGGER series_tag_searchable_after_insert;
CREATE TRIGGER series_tag_searchable_after_insert AFTER INSERT ON series_tag BEGIN
    INSERT INTO search_name (kind, name)
    SELECT 'tag', new.name
    WHERE NOT EXISTS (SELECT 1 FROM search_name WHERE kind = 'tag' AND name = new.name);
END;

DROP TRIGGER series_tag_unsearchable_after_delete;

CREATE TRIGGER series_tag_unsearchable_after_delete AFTER DELETE ON series_tag
WHEN NOT EXISTS (SELECT 1 FROM series_tag WHERE name = old.name)
    AND NOT EXISTS (SELECT 1 FROM label_tag WHERE name = old.name)
BEGIN
    DELETE FROM search_name WHERE kind = 'tag' AND name = old.name;
END;

CREATE TRIGGER label_tag_searchable_after_insert AFTER INSERT ON label_tag BEGIN
    INSERT INTO search_name (kind, name)
    SELECT 'tag', new.name
    WHERE NOT EXISTS (SELECT 1 FROM search_name WHERE kind = 'tag' AND name = new.name);
END;

CREATE TRIGGER label_tag_unsearchable_after_delete AFTER DELETE ON label_tag
WHEN NOT EXISTS (SELECT 1 FROM label_tag WHERE name = old.name)
    AND NOT EXISTS (SELECT 1 FROM series_tag WHERE name = old.name)
BEGIN
    DELETE FROM search_name WHERE kind = 'tag' AND name = old.name;
END;

CREATE TRIGGER label_tag_searchable_after_rename AFTER UPDATE OF name ON label_tag
WHEN new.name <> old.name
BEGIN
    DELETE FROM search_name WHERE kind = 'tag' AND name = old.name
        AND NOT EXISTS (SELECT 1 FROM label_tag WHERE name = old.name)
        AND NOT EXISTS (SELECT 1 FROM series_tag WHERE name = old.name);
    INSERT INTO search_name (kind, name)
    SELECT 'tag', new.name
    WHERE NOT EXISTS (SELECT 1 FROM search_name WHERE kind = 'tag' AND name = new.name);
END;
