use std::collections::BTreeSet;

use omnileaf_sync_proto::{MergeClass, SeriesId, Value, norm};

use super::Writer;
use crate::{
    Error,
    catalog::metadata_tags_of_series,
    store::{
        key::{Key, SeriesEditKey},
        metadata_tag_version,
        series_edit::{
            SeriesEdits, clean_tags, encode_people_keeping_unread, encode_tags, series_edits,
        },
    },
};

impl Writer<'_> {
    #[tracing::instrument(skip_all, fields(%series))]
    pub fn edit_series(&mut self, series: SeriesId, edits: SeriesEdits) -> Result<(), Error> {
        self.edit_series_fields(series, edits, |_| true)
    }

    pub(super) fn edit_series_fields(
        &mut self,
        series: SeriesId,
        edits: SeriesEdits,
        includes: impl Fn(SeriesEditKey) -> bool,
    ) -> Result<(), Error> {
        let wanted = edits.normalized();
        if let Some(too_long) = wanted.too_long() {
            return Err(too_long);
        }
        let kept = series_edits(self.connection, series)?;
        let title = SeriesEditKey::Title(series);
        if includes(title) && wanted.title != kept.title {
            self.write_edit(title, &optional_text(wanted.title))?;
        }
        let summary = SeriesEditKey::Summary(series);
        if includes(summary) && wanted.summary != kept.summary {
            self.write_edit(summary, &optional_text(wanted.summary))?;
        }
        let people = SeriesEditKey::People(series);
        if includes(people) && wanted.people != kept.people {
            let stored = self.stored_text(people)?.unwrap_or_default();
            self.write_edit(
                people,
                &optional_text(
                    wanted
                        .people
                        .map(|names| encode_people_keeping_unread(&names, &stored)),
                ),
            )?;
        }
        let tags = SeriesEditKey::Tags(series);
        if includes(tags) && wanted.tags != kept.tags {
            self.write_edit(
                tags,
                &optional_text(wanted.tags.map(|names| encode_tags(&names))),
            )?;
        }
        let adult = SeriesEditKey::Adult(series);
        if includes(adult) && wanted.is_adult != kept.is_adult {
            self.write_edit(adult, &Value::Bool(wanted.is_adult))?;
        }
        Ok(())
    }

    pub fn remove_metadata_tags(
        &mut self,
        series: SeriesId,
        removed: &BTreeSet<String>,
        observed: &str,
    ) -> Result<(), Error> {
        let effective = metadata_tags_of_series(self.connection, series)?;
        if metadata_tag_version(self.connection, series, &effective)? != observed {
            return Err(Error::TagsChanged { series });
        }
        let mut tags = series_edits(self.connection, series)?
            .tags
            .unwrap_or(effective);
        let before = tags.len();
        tags.retain(|tag| !removed.contains(&norm(tag)));
        if tags.len() < before {
            let cleaned = clean_tags(&tags);
            if cleaned.len() < tags.iter().collect::<BTreeSet<_>>().len() {
                return Err(Error::IndistinguishableMetadataTags { series });
            }
            self.write_edit(
                SeriesEditKey::Tags(series),
                &Value::Text(encode_tags(&cleaned)),
            )?;
        }
        Ok(())
    }

    fn stored_text(&self, key: SeriesEditKey) -> Result<Option<String>, Error> {
        Ok(self
            .register_at(Key::SeriesEdit(key))?
            .and_then(|register| Value::from_cbor(&register.value).ok())
            .and_then(|value| match value {
                Value::Text(text) => Some(text),
                Value::Null
                | Value::Bool(_)
                | Value::Unsigned(_)
                | Value::Bytes(_)
                | Value::List(_) => None,
            }))
    }

    fn write_edit(&mut self, key: SeriesEditKey, value: &Value) -> Result<(), Error> {
        self.write(Key::SeriesEdit(key), MergeClass::LastWriterWins, value)
    }
}

fn optional_text(text: Option<String>) -> Value {
    text.map_or(Value::Null, Value::Text)
}
