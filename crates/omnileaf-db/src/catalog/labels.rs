use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{CategoryId, SeriesId, TagId, norm};
use rusqlite::{Connection, named_params};

use crate::{
    Error,
    adult_content::AdultHiding,
    catalog::{staged_rows::snapshot, stored_id::stored_id},
    store::{metadata_tag_version, personal_tag_version},
};

const SUGGESTED_TAGS: usize = 10;
const CATEGORIES: &str =
    "SELECT category_id, name FROM category ORDER BY position, name, category_id";
const TAGS: &str = "SELECT tag_id, name FROM label_tag ORDER BY name COLLATE NOCASE, name";
const SHOWN_SERIES_WITH_EACH_TAG: &str =
    "SELECT label_tag.name, count(series.local_id) FROM label_tag
    LEFT JOIN series_label_tag ON series_label_tag.tag_id = label_tag.tag_id
    LEFT JOIN series ON series.id = series_label_tag.series_id AND series.reading_stage IS NOT NULL
    GROUP BY label_tag.tag_id
    ORDER BY label_tag.name COLLATE NOCASE, label_tag.name";
const SERIES_SHOWN_WHILE_HIDING_ADULT_WITH_EACH_TAG: &str = concat!(
    "SELECT label_tag.name, count(series.local_id) FROM label_tag
    LEFT JOIN series_label_tag ON series_label_tag.tag_id = label_tag.tag_id
    LEFT JOIN series ON series.id = series_label_tag.series_id AND series.reading_stage IS NOT NULL
        AND NOT ",
    crate::adult_content::in_hidden_adult_series!("series"),
    "
    GROUP BY label_tag.tag_id
    HAVING count(series.local_id) > 0 OR count(series_label_tag.series_id) = 0
    ORDER BY label_tag.name COLLATE NOCASE, label_tag.name"
);
const CATEGORIES_OF_SERIES: &str =
    "SELECT category_id AS label FROM series_category WHERE series_id = ?1";
const TAGS_OF_SERIES: &str = "SELECT tag_id AS label FROM series_label_tag WHERE series_id = ?1";
const METADATA_TAGS_OF_SERIES: &str = "SELECT series_tag.name FROM series_tag
    JOIN series ON series.local_id = series_tag.series_local_id WHERE series.id = ?1
    ORDER BY series_tag.name COLLATE NOCASE, series_tag.name";
const LABEL_TAGS_OF_SERIES: &str = "SELECT label_tag.tag_id, label_tag.name FROM series_label_tag
    JOIN label_tag ON label_tag.tag_id = series_label_tag.tag_id
    WHERE series_label_tag.series_id = ?1";
const SUGGESTED_LABEL_TAGS: &str = concat!(
    "SELECT label_tag.name, label_tag.norm_name FROM label_tag
    WHERE NOT :leaves_out_adult
        OR NOT EXISTS (
            SELECT 1 FROM series_label_tag WHERE tag_id = label_tag.tag_id
        )
        OR EXISTS (
            SELECT 1 FROM series_label_tag
            JOIN series ON series.id = series_label_tag.series_id
            WHERE series_label_tag.tag_id = label_tag.tag_id
                AND series.reading_stage IS NOT NULL AND NOT ",
    crate::adult_content::in_hidden_adult_series!("series"),
    "
        )
    ORDER BY label_tag.name COLLATE NOCASE, label_tag.name"
);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredCategory {
    pub id: CategoryId,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredTag {
    pub name: String,
    pub series_count: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CategoryHolding {
    pub category: StoredCategory,
    pub holding: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TagHolding {
    pub tag: String,
    pub holding: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SeriesLabelHoldings {
    pub categories: Vec<CategoryHolding>,
    pub tags: Vec<TagHolding>,
    pub suggested_tags: Vec<String>,
    pub tag_sources: Option<TagSources>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TagSources {
    pub metadata: String,
    pub personal: BTreeMap<String, String>,
}

#[tracing::instrument(skip_all)]
pub fn library_categories(connection: &Connection) -> Result<Vec<StoredCategory>, Error> {
    let mut statement = connection.prepare(CATEGORIES)?;
    let categories = statement
        .query_map([], |row| {
            Ok(StoredCategory {
                id: stored_id(row, "category_id")?,
                name: row.get("name")?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(categories)
}

#[tracing::instrument(skip_all)]
pub fn library_tags(connection: &Connection, hiding: AdultHiding) -> Result<Vec<StoredTag>, Error> {
    let mut statement = connection.prepare(if hiding.leaves_out_adult {
        SERIES_SHOWN_WHILE_HIDING_ADULT_WITH_EACH_TAG
    } else {
        SHOWN_SERIES_WITH_EACH_TAG
    })?;
    let tags = statement
        .query_map(&hiding.params_while_hiding()[..], |row| {
            Ok(StoredTag {
                name: row.get(0)?,
                series_count: row.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(tags)
}

#[tracing::instrument(skip_all, fields(series = series.len()))]
pub fn series_labels(
    connection: &Connection,
    series: &[SeriesId],
) -> Result<SeriesLabelHoldings, Error> {
    let categories = category_holdings(connection, series)?;
    let with_tag = tally::<TagId>(connection, TAGS_OF_SERIES, series)?;
    let mut tags = Vec::new();
    let mut statement = connection.prepare(TAGS)?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let id: TagId = stored_id(row, "tag_id")?;
        if let Some(&holding) = with_tag.get(&id) {
            tags.push(TagHolding {
                tag: row.get("name")?,
                holding,
            });
        }
    }
    let suggested_tags = suggested_tags(connection, series, &tags)?;
    Ok(SeriesLabelHoldings {
        categories,
        tags,
        suggested_tags,
        tag_sources: None,
    })
}

pub fn labels_of_single_series(
    connection: &Connection,
    series: SeriesId,
    hiding: AdultHiding,
) -> Result<SeriesLabelHoldings, Error> {
    let _snapshot = snapshot(connection)?;
    let categories = category_holdings(connection, &[series])?;
    let metadata = metadata_tags_of_series(connection, series)?;
    let labels = personal_labels_of_series(connection, series)?;
    let mut personal = BTreeMap::new();
    for (id, name) in &labels {
        if let Some(version) = personal_tag_version(connection, series, (*id, name))? {
            personal.insert(id.to_string(), version);
        }
    }
    let tag_sources = TagSources {
        metadata: metadata_tag_version(connection, series, &metadata)?,
        personal,
    };
    let tags = merge_tags(metadata, labels);
    let names: BTreeSet<_> = tags.iter().map(|tag| norm(tag)).collect();
    let suggested_tags = suggest_label_tags(connection, hiding, &names)?;
    let tags = tags
        .into_iter()
        .map(|tag| TagHolding { tag, holding: 1 })
        .collect();
    Ok(SeriesLabelHoldings {
        categories,
        tags,
        suggested_tags,
        tag_sources: Some(tag_sources),
    })
}

fn category_holdings(
    connection: &Connection,
    series: &[SeriesId],
) -> Result<Vec<CategoryHolding>, Error> {
    let in_category = tally::<CategoryId>(connection, CATEGORIES_OF_SERIES, series)?;
    Ok(library_categories(connection)?
        .into_iter()
        .map(|category| CategoryHolding {
            holding: in_category.get(&category.id).copied().unwrap_or(0),
            category,
        })
        .collect())
}

fn tally<L>(
    connection: &Connection,
    query: &str,
    series: &[SeriesId],
) -> Result<BTreeMap<L, u32>, Error>
where
    L: Ord + for<'bytes> TryFrom<&'bytes [u8], Error = omnileaf_sync_proto::IdError>,
{
    let mut statement = connection.prepare(query)?;
    let mut held = BTreeMap::new();
    for series in series {
        let labels =
            statement.query_map([series.as_bytes()], |row| stored_id::<L>(row, "label"))?;
        for label in labels {
            *held.entry(label?).or_insert(0) += 1;
        }
    }
    Ok(held)
}

pub(crate) fn metadata_tags_of_series(
    connection: &Connection,
    series: SeriesId,
) -> Result<Vec<String>, Error> {
    tags_of_series(connection, METADATA_TAGS_OF_SERIES, series)
}

pub fn merge_series_tags(
    connection: &Connection,
    series: SeriesId,
    metadata: Vec<String>,
) -> Result<Vec<String>, Error> {
    Ok(merge_tags(
        metadata,
        personal_labels_of_series(connection, series)?,
    ))
}

pub(crate) fn personal_labels_of_series(
    connection: &Connection,
    series: SeriesId,
) -> Result<Vec<(TagId, String)>, Error> {
    Ok(connection
        .prepare_cached(LABEL_TAGS_OF_SERIES)?
        .query_map([series.as_bytes()], |row| {
            Ok((stored_id(row, "tag_id")?, row.get("name")?))
        })?
        .collect::<Result<_, _>>()?)
}

fn merge_tags(metadata: Vec<String>, labels: Vec<(TagId, String)>) -> Vec<String> {
    let mut labels: BTreeMap<_, _> = labels
        .into_iter()
        .map(|(_, tag)| (norm(&tag), tag))
        .collect();
    let mut seen = BTreeSet::new();
    let mut tags = Vec::with_capacity(metadata.len() + labels.len());
    for tag in metadata {
        let name = norm(&tag);
        if seen.insert(name.clone()) {
            tags.push(labels.remove(&name).unwrap_or(tag));
        }
    }
    tags.extend(labels.into_values());
    tags
}

fn suggest_label_tags(
    connection: &Connection,
    hiding: AdultHiding,
    carried: &BTreeSet<String>,
) -> Result<Vec<String>, Error> {
    let mut query = connection.prepare_cached(SUGGESTED_LABEL_TAGS)?;
    let mut rows = query.query(named_params! {
        ":leaves_out_adult": hiding.leaves_out_adult,
        ":counts_age_ratings": hiding.counts_age_ratings,
    })?;
    let mut suggested = Vec::new();
    while suggested.len() < SUGGESTED_TAGS {
        let Some(row) = rows.next()? else {
            break;
        };
        if !carried.contains(&row.get::<_, String>(1)?) {
            suggested.push(row.get(0)?);
        }
    }
    Ok(suggested)
}

fn tags_of_series(
    connection: &Connection,
    query: &str,
    series: SeriesId,
) -> Result<Vec<String>, Error> {
    Ok(connection
        .prepare_cached(query)?
        .query_map([series.as_bytes()], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

fn suggested_tags(
    connection: &Connection,
    series: &[SeriesId],
    carried: &[TagHolding],
) -> Result<Vec<String>, Error> {
    let carried: Vec<String> = carried.iter().map(|held| norm(&held.tag)).collect();
    let mut statement = connection.prepare(METADATA_TAGS_OF_SERIES)?;
    let mut series_carrying: BTreeMap<String, u32> = BTreeMap::new();
    for series in series {
        let names = statement.query_map([series.as_bytes()], |row| row.get::<_, String>(0))?;
        for name in names {
            *series_carrying.entry(name?).or_insert(0) += 1;
        }
    }
    let mut suggestions: Vec<(String, u32)> = series_carrying
        .into_iter()
        .filter(|(name, _)| !carried.contains(&norm(name)))
        .collect();
    suggestions.sort_by(|(first_name, first), (second_name, second)| {
        second.cmp(first).then_with(|| first_name.cmp(second_name))
    });
    Ok(suggestions
        .into_iter()
        .take(SUGGESTED_TAGS)
        .map(|(name, _)| name)
        .collect())
}

#[cfg(test)]
mod tests {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    use super::*;
    use crate::{
        Database,
        scratch::ScratchLibrary,
        store::{Clock, Store},
    };

    const TAGS: usize = 100;
    const MEMBERS_PER_TAG: usize = 100;

    struct StoppedClock;

    impl Clock for StoppedClock {
        fn now_unix_ms(&self) -> u64 {
            0
        }
    }

    fn put_tag_memberships(scratch: &ScratchLibrary) {
        let store = Store::new(Database::open(&scratch.config).unwrap(), StoppedClock);
        let written = store.write(|writer| {
            for tag in 0..TAGS {
                let id = writer.create_tag(&format!("tag {tag:02}"))?;
                let members: Vec<SeriesId> = (0..MEMBERS_PER_TAG)
                    .map(|member| {
                        SeriesId::local(&format!("Sample Series {tag:02} {member:02}")).unwrap()
                    })
                    .collect();
                writer.set_tag_members(id, &members, true)?;
            }
            Ok(())
        });
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(written)
            .unwrap();
    }

    #[test]
    fn finds_ten_suggestions_without_counting_ten_thousand_tag_memberships() {
        let scratch = ScratchLibrary::new("label-suggestions-work");
        put_tag_memberships(&scratch);
        let mut connection = Connection::open(&scratch.config.path).unwrap();
        let memberships: usize = connection
            .query_row("SELECT count(*) FROM series_label_tag", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(memberships, TAGS * MEMBERS_PER_TAG);
        let series = SeriesId::local("Sample Series").unwrap();
        let steps = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&steps);
        connection
            .progress_handler(
                100,
                Some(move || {
                    counted.fetch_add(100, Ordering::Relaxed);
                    false
                }),
            )
            .unwrap();

        let labels = labels_of_single_series(&connection, series, AdultHiding::default()).unwrap();

        assert_eq!(
            labels.suggested_tags,
            (0..10).map(|n| format!("tag {n:02}")).collect::<Vec<_>>()
        );
        let steps = steps.load(Ordering::Relaxed);
        assert!(steps < 5_000, "suggested labels took {steps} SQLite steps");
    }
}
