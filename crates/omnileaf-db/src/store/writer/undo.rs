use std::collections::BTreeMap;

use omnileaf_sync_proto::{
    BookId, CategoryId, Hlc, MergeClass, NODE_ID_LENGTH, NodeId, ProfileId, Stamp, TagId, Value,
};
use rusqlite::{OptionalExtension, types::Type};

use super::{CategoryRename, Writer};
use crate::{
    Error,
    store::key::{Key, LabelKey},
};

const REGISTER: &str = "SELECT hlc, node, value FROM sync_register
     WHERE profile = ?1 AND entity = ?2 AND id = ?3 AND field = ?4";

#[derive(Clone)]
pub struct LibraryUndo {
    profile: ProfileId,
    fields: BTreeMap<Key, WrittenField>,
    kind: UndoKind,
}

#[derive(Clone)]
pub(super) struct WrittenField {
    pub(super) before: Value,
    pub(super) stamp: Stamp,
}

#[derive(Clone)]
enum UndoKind {
    ReadMarks,
    Tag {
        source: TagId,
        target: TagId,
        before: String,
    },
    Category {
        id: CategoryId,
        before: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RestoredChange {
    Restored,
    NameTaken,
    Unavailable,
}

impl LibraryUndo {
    #[must_use]
    pub const fn is_read_mark(&self) -> bool {
        matches!(self.kind, UndoKind::ReadMarks)
    }
}

impl Writer<'_> {
    #[tracing::instrument(skip_all, fields(books = books.len(), is_read))]
    pub fn mark_books_undoable(
        &mut self,
        books: &[BookId],
        is_read: bool,
    ) -> Result<LibraryUndo, Error> {
        let ((), fields) = self.capture(|writer| {
            books
                .iter()
                .try_for_each(|&book| writer.set_read(book, is_read))
        })?;
        Ok(self.undo_with(fields, UndoKind::ReadMarks))
    }

    #[tracing::instrument(skip_all, fields(%tag))]
    pub fn rename_tag_undoable(&mut self, tag: TagId, to: &str) -> Result<LibraryUndo, Error> {
        let before = self.connection.query_row(
            "SELECT name FROM label_tag WHERE tag_id = ?1",
            [tag.as_bytes()],
            |row| row.get(0),
        )?;
        let (target, fields) = self.capture(|writer| writer.rename_tag(tag, to))?;
        Ok(self.undo_with(
            fields,
            UndoKind::Tag {
                source: tag,
                target,
                before,
            },
        ))
    }

    #[tracing::instrument(skip_all, fields(%category))]
    pub fn rename_category_undoable(
        &mut self,
        category: CategoryId,
        to: &str,
    ) -> Result<Option<LibraryUndo>, Error> {
        let before = self.connection.query_row(
            "SELECT name FROM category WHERE category_id = ?1",
            [category.as_bytes()],
            |row| row.get(0),
        )?;
        let (renamed, fields) = self.capture(|writer| writer.rename_category(category, to))?;
        Ok(match renamed {
            CategoryRename::Renamed => Some(self.undo_with(
                fields,
                UndoKind::Category {
                    id: category,
                    before,
                },
            )),
            CategoryRename::NameTaken => None,
        })
    }

    fn capture<T>(
        &mut self,
        write: impl FnOnce(&mut Self) -> Result<T, Error>,
    ) -> Result<(T, BTreeMap<Key, WrittenField>), Error> {
        self.captured = Some(BTreeMap::new());
        let written = write(self);
        let fields = self.captured.take().unwrap_or_default();
        Ok((written?, fields))
    }

    fn undo_with(&self, fields: BTreeMap<Key, WrittenField>, kind: UndoKind) -> LibraryUndo {
        LibraryUndo {
            profile: self.local.profile(),
            fields,
            kind,
        }
    }

    pub(super) fn register_at(&self, key: Key) -> Result<Option<(Stamp, Value)>, Error> {
        let address = key.address(self.local.profile());
        Ok(self
            .connection
            .prepare_cached(REGISTER)?
            .query_row(
                (
                    address.profile.as_bytes(),
                    address.entity,
                    address.id,
                    &*address.field,
                ),
                |row| {
                    let stamp = Stamp {
                        hlc: Hlc::from(row.get::<_, u64>(0)?),
                        node: NodeId::from(row.get::<_, [u8; NODE_ID_LENGTH]>(1)?),
                    };
                    let value = Value::from_cbor(&row.get::<_, Vec<u8>>(2)?).map_err(|error| {
                        rusqlite::Error::FromSqlConversionFailure(2, Type::Blob, Box::new(error))
                    })?;
                    Ok((stamp, value))
                },
            )
            .optional()?)
    }

    #[tracing::instrument(skip_all)]
    pub fn restore(&mut self, undo: &LibraryUndo) -> Result<RestoredChange, Error> {
        if self.local.profile() != undo.profile {
            return Ok(RestoredChange::Unavailable);
        }
        for (&key, field) in &undo.fields {
            if self
                .register_at(key)?
                .is_none_or(|(stamp, _)| stamp != field.stamp)
            {
                return Ok(RestoredChange::Unavailable);
            }
        }
        if let Some(refused) = self.restore_conflict(&undo.kind)? {
            return Ok(refused);
        }
        for (&key, field) in &undo.fields {
            self.write(key, MergeClass::LastWriterWins, &field.before)?;
        }
        Ok(RestoredChange::Restored)
    }

    fn restore_conflict(&self, kind: &UndoKind) -> Result<Option<RestoredChange>, Error> {
        Ok(match kind {
            UndoKind::ReadMarks => None,
            UndoKind::Category { id, before } => {
                if !self.has_category(*id)? {
                    return Ok(Some(RestoredChange::Unavailable));
                }
                self.category_named(before)?
                    .is_some_and(|held| held != *id)
                    .then_some(RestoredChange::NameTaken)
            }
            UndoKind::Tag {
                source,
                target,
                before,
            } => {
                if !self.has_tag(*target)? || self.has_tag(*source)? != (source == target) {
                    return Ok(Some(RestoredChange::Unavailable));
                }
                if source != target
                    && self
                        .register_at(LabelKey::TagName(*source).into())?
                        .is_none_or(
                            |(_, value)| !matches!(value, Value::Text(kept) if kept == *before),
                        )
                {
                    return Ok(Some(RestoredChange::Unavailable));
                }
                self.tag_named(before)?
                    .is_some_and(|held| held != *source)
                    .then_some(RestoredChange::NameTaken)
            }
        })
    }
}
