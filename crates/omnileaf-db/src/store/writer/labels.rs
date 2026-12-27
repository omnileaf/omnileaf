use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{CategoryId, Hlc, MergeClass, SeriesId, TagId, Value, norm};
use rusqlite::OptionalExtension;

use super::Writer;
use crate::{
    Error,
    catalog::{personal_labels_of_series, stored_id::stored_id},
    library_tabs::forget_category_tab,
    limits::{MAX_NAME_BYTES, cleaned_name},
    store::{
        key::{Key, LabelKey},
        personal_tag_version, register,
        series_carry::{CopyTime, SeriesCopy},
    },
};

const GAP_BETWEEN_CATEGORIES: u64 = 1000;
const CATEGORY_EXISTS: &str = "SELECT EXISTS (SELECT 1 FROM category WHERE category_id = ?1)";
const TAG_EXISTS: &str = "SELECT EXISTS (SELECT 1 FROM label_tag WHERE tag_id = ?1)";
const LAST_CATEGORY_POSITION: &str =
    "SELECT coalesce(max(position), 0) FROM category WHERE position < ?1";
const CATEGORY_NAMES: &str = "SELECT category_id, name FROM category ORDER BY category_id";
const TAG_NAMED: &str = "SELECT tag_id FROM label_tag WHERE norm_name = ?1 ORDER BY tag_id LIMIT 1";
const SERIES_IN_CATEGORY: &str =
    "SELECT series_id FROM series_category WHERE category_id = ?1 ORDER BY series_id";
const SERIES_WITH_TAG: &str =
    "SELECT series_id FROM series_label_tag WHERE tag_id = ?1 ORDER BY series_id";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CategoryRename {
    Renamed,
    NameTaken,
}

impl Writer<'_> {
    pub fn has_category(&self, category: CategoryId) -> Result<bool, Error> {
        Ok(self
            .connection
            .query_row(CATEGORY_EXISTS, [category.as_bytes()], |row| row.get(0))?)
    }

    pub fn has_tag(&self, tag: TagId) -> Result<bool, Error> {
        Ok(self
            .connection
            .query_row(TAG_EXISTS, [tag.as_bytes()], |row| row.get(0))?)
    }

    #[tracing::instrument(skip_all, fields(name))]
    pub fn create_category(&mut self, name: &str) -> Result<CategoryId, Error> {
        let name = &label_name(name)?;
        if let Some(category) = self.category_named(name)? {
            return Ok(category);
        }
        let category = self.free_category_id(name)?;
        let position = self.next_category_position()?;
        self.write_label(LabelKey::CategoryName(category), &Value::Text(name.into()))?;
        self.write_label(
            LabelKey::CategoryOrder(category),
            &Value::Unsigned(position),
        )?;
        self.write_label(LabelKey::CategoryDeleted(category), &Value::Bool(false))?;
        Ok(category)
    }

    #[tracing::instrument(skip_all, fields(%category, is_member))]
    pub fn set_category_members(
        &mut self,
        category: CategoryId,
        series: &[SeriesId],
        is_member: bool,
    ) -> Result<(), Error> {
        for series in series {
            self.write_label(
                LabelKey::SeriesCategory {
                    series: *series,
                    category,
                },
                &Value::Bool(is_member),
            )?;
        }
        Ok(())
    }

    #[tracing::instrument(skip_all, fields(%category))]
    pub fn delete_category(&mut self, category: CategoryId) -> Result<(), Error> {
        let members = self.members_of(SERIES_IN_CATEGORY, category.as_bytes())?;
        self.set_category_members(category, &members, false)?;
        forget_category_tab(self.connection, &category.to_string())?;
        self.write_label(LabelKey::CategoryDeleted(category), &Value::Bool(true))
    }

    pub fn category_named(&self, name: &str) -> Result<Option<CategoryId>, Error> {
        let wanted = norm(name);
        let mut statement = self.connection.prepare(CATEGORY_NAMES)?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let stored: String = row.get("name")?;
            if norm(&stored) == wanted {
                return Ok(Some(stored_id(row, "category_id")?));
            }
        }
        Ok(None)
    }

    #[tracing::instrument(skip_all, fields(%category, to))]
    pub fn rename_category(
        &mut self,
        category: CategoryId,
        to: &str,
    ) -> Result<CategoryRename, Error> {
        let to = &label_name(to)?;
        if self
            .category_named(to)?
            .is_some_and(|holder| holder != category)
        {
            return Ok(CategoryRename::NameTaken);
        }
        self.write_label(LabelKey::CategoryName(category), &Value::Text(to.into()))?;
        Ok(CategoryRename::Renamed)
    }

    #[tracing::instrument(skip_all, fields(name))]
    pub fn create_tag(&mut self, name: &str) -> Result<TagId, Error> {
        let name = &label_name(name)?;
        if let Some(tag) = self.tag_named(name)? {
            return Ok(tag);
        }
        let tag = self.free_tag_id(name)?;
        self.write_label(LabelKey::TagName(tag), &Value::Text(name.into()))?;
        self.write_label(LabelKey::TagDeleted(tag), &Value::Bool(false))?;
        Ok(tag)
    }

    pub fn tag_named(&self, name: &str) -> Result<Option<TagId>, Error> {
        Ok(self
            .connection
            .query_row(TAG_NAMED, [norm(name)], |row| stored_id(row, "tag_id"))
            .optional()?)
    }

    pub fn remove_observed_tags(
        &mut self,
        series: SeriesId,
        removed: &BTreeSet<String>,
        observed: &BTreeMap<String, String>,
    ) -> Result<(), Error> {
        for (tag, name) in personal_labels_of_series(self.connection, series)? {
            if !removed.contains(&norm(&name)) {
                continue;
            }
            let current = personal_tag_version(self.connection, series, (tag, &name))?;
            if current.as_ref() != observed.get(&tag.to_string()) {
                return Err(Error::TagsChanged { series });
            }
            self.set_tag_members(tag, &[series], false)?;
        }
        Ok(())
    }

    #[tracing::instrument(skip_all, fields(%tag, is_member))]
    pub fn set_tag_members(
        &mut self,
        tag: TagId,
        series: &[SeriesId],
        is_member: bool,
    ) -> Result<(), Error> {
        for series in series {
            self.write_label(
                LabelKey::SeriesTag {
                    series: *series,
                    tag,
                },
                &Value::Bool(is_member),
            )?;
        }
        Ok(())
    }

    #[tracing::instrument(skip_all, fields(%tag))]
    pub fn delete_tag(&mut self, tag: TagId) -> Result<Vec<SeriesId>, Error> {
        let members = self.members_of(SERIES_WITH_TAG, tag.as_bytes())?;
        self.set_tag_members(tag, &members, false)?;
        self.write_label(LabelKey::TagDeleted(tag), &Value::Bool(true))?;
        Ok(members)
    }

    #[tracing::instrument(skip_all, fields(%tag, to))]
    pub fn rename_tag(&mut self, tag: TagId, to: &str) -> Result<TagId, Error> {
        let to = &label_name(to)?;
        match self.tag_named(to)? {
            Some(target) if target != tag => {
                let members = self.members_of(SERIES_WITH_TAG, tag.as_bytes())?;
                self.keep_tag_off(tag, target)?;
                self.set_tag_members(target, &members, true)?;
                self.delete_tag(tag)?;
                Ok(target)
            }
            _ => {
                self.write_label(LabelKey::TagName(tag), &Value::Text(to.into()))?;
                Ok(tag)
            }
        }
    }

    /// Counts a tag as taken off each series an equal one was taken off, or a series that took another's place would be given it from there under its new name, but as cleared before any edit, so that it gives way to the tag given on any device.
    fn keep_tag_off(&mut self, tag: TagId, renamed_onto: TagId) -> Result<(), Error> {
        let profile = self.local.profile();
        let copies: Vec<_> = register::series_cleared_of(
            self.connection,
            profile,
            (&tag.membership_field(), &renamed_onto.membership_field()),
        )?
        .into_iter()
        .map(|(series, value)| SeriesCopy {
            profile,
            key: LabelKey::SeriesTag {
                series,
                tag: renamed_onto,
            }
            .into(),
            value,
            time: CopyTime::OfTheEdit(Hlc::ZERO),
        })
        .collect();
        self.carry_series_settings(&copies)
    }

    fn free_tag_id(&mut self, name: &str) -> Result<TagId, Error> {
        let derived = TagId::from_name(name)?;
        if !self.has_tag(derived)? {
            return Ok(derived);
        }
        let stamp = self.local.stamp(self.now_unix_ms)?;
        Ok(TagId::minted(name, stamp.node, stamp.hlc)?)
    }

    fn free_category_id(&mut self, name: &str) -> Result<CategoryId, Error> {
        let derived = CategoryId::from_name(name)?;
        if !self.has_category(derived)? {
            return Ok(derived);
        }
        let stamp = self.local.stamp(self.now_unix_ms)?;
        Ok(CategoryId::minted(name, stamp.node, stamp.hlc)?)
    }

    fn next_category_position(&self) -> Result<u64, Error> {
        let last: u64 = self
            .connection
            .query_row(LAST_CATEGORY_POSITION, [i64::MAX], |row| row.get(0))?;
        Ok(last.saturating_add(GAP_BETWEEN_CATEGORIES))
    }

    fn members_of(&self, query: &str, label: &[u8; 16]) -> Result<Vec<SeriesId>, Error> {
        let mut statement = self.connection.prepare(query)?;
        let series = statement
            .query_map([label], |row| stored_id(row, "series_id"))?
            .collect::<Result<_, _>>()?;
        Ok(series)
    }

    fn write_label(&mut self, key: LabelKey, value: &Value) -> Result<(), Error> {
        self.write(Key::Label(key), MergeClass::LastWriterWins, value)
    }
}

fn label_name(name: &str) -> Result<String, Error> {
    let cleaned = cleaned_name(name);
    if cleaned.is_empty() {
        Err(Error::NameEmpty)
    } else if cleaned.len() > MAX_NAME_BYTES {
        Err(Error::NameTooLong)
    } else {
        Ok(cleaned)
    }
}
