use std::collections::{BTreeMap, BTreeSet};

use omnileaf_sync_proto::{
    BookId, BookmarkId, CategoryId, MergeClass, PictureName, ProfileId, Register, SeriesId, Stamp,
    TagId, Value,
};

use super::{CategoryRename, Writer};
use crate::{
    Error,
    catalog::series_overview,
    store::{
        bookmark_notes::{BookmarkNote, is_bookmarked, note_at, put_note},
        key::{BookmarkKey, Key, LabelKey, LatestKey, SeriesEditKey},
        read_inheritance,
        register::{self, StoredRegister},
        series_cover::{self, CoverPicture, SeriesCoverChange},
        series_edit::SeriesEdits,
    },
};

#[derive(Clone)]
pub struct LibraryUndo {
    profile: ProfileId,
    fields: BTreeMap<Key, WrittenField>,
    kind: UndoKind,
    /// The picture shown before the cover was changed, which the library let go of with the change.
    cover_before: Option<CoverPicture>,
    picture_brought: Option<Box<BroughtPicture>>,
}

/// The picture of a cover chosen again when it was not here, which was all the change brought.
#[derive(Clone)]
struct BroughtPicture {
    series: SeriesId,
    name: PictureName,
    /// Every series whose cover waited for it, with when that cover was chosen.
    waiting: BTreeMap<SeriesId, Stamp>,
}

#[derive(Clone)]
pub(super) struct WrittenField {
    pub(super) before: PriorValue,
    pub(super) after: Register,
}

#[derive(Clone)]
pub(super) enum PriorValue {
    Written(Value),
    InheritedRead(BookId),
}

#[derive(Clone)]
enum UndoKind {
    BookmarkRemovals(Vec<RemovedBookmark>),
    BookmarkAdditions(Vec<(BookId, u32)>),
    ReadMarks {
        changed: BTreeSet<BookId>,
    },
    SeriesDetails(SeriesId),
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

#[derive(Clone)]
struct RemovedBookmark {
    book: BookId,
    page: u32,
    note: Option<BookmarkNote>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RestoredChange {
    Restored,
    NameTaken,
    Unavailable,
}

impl LibraryUndo {
    #[must_use]
    pub fn affects_reading(&self) -> bool {
        matches!(self.kind, UndoKind::ReadMarks { .. })
    }

    #[must_use]
    pub fn is_bookmark_addition(&self) -> bool {
        matches!(self.kind, UndoKind::BookmarkAdditions(_))
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.fields.is_empty() && self.picture_brought.is_none()
    }
}

/// The picture a cover chosen brings to a series that showed none.
fn brought_picture(
    change: Option<&SeriesCoverChange>,
    shown_before: Option<&CoverPicture>,
) -> Option<PictureName> {
    match change {
        Some(SeriesCoverChange::Chosen(_, picture)) if shown_before.is_none() => {
            Some(picture.name())
        }
        _ => None,
    }
}

/// Whether nothing was written over the change, though a book still on no page may have been marked unread again since.
fn is_as_left(key: Key, held: &StoredRegister, left: &Register) -> bool {
    let is_place = matches!(key, Key::Latest(LatestKey::BookPosition(_)));
    held.matches(left) || (is_place && held.value == left.value)
}

impl Writer<'_> {
    #[tracing::instrument(skip_all)]
    pub fn add_bookmarks_undoable(
        &mut self,
        places: impl IntoIterator<Item = (BookId, u32)>,
    ) -> Result<(Vec<(BookId, u32)>, LibraryUndo), Error> {
        self.guarded(|writer| {
            let (added, mut fields) = writer.capture(|writer| {
                let mut added = Vec::new();
                for (book, page) in places {
                    if !is_bookmarked(writer.connection, book, page)? {
                        writer.set_bookmark(book, page, true)?;
                        added.push((book, page));
                    }
                }
                Ok(added)
            })?;
            fields.retain(|key, _| matches!(key, Key::Bookmark(BookmarkKey::Deleted(_))));
            let undo = writer.undo_with(fields, UndoKind::BookmarkAdditions(added.clone()));
            Ok((added, undo))
        })
    }

    #[tracing::instrument(skip_all)]
    pub fn remove_bookmarks_undoable(
        &mut self,
        places: impl IntoIterator<Item = (BookId, u32)>,
    ) -> Result<(Vec<(BookId, u32)>, LibraryUndo), Error> {
        self.guarded(|writer| {
            let (removed, fields) = writer.capture(|writer| {
                let mut removed = Vec::new();
                for (book, page) in places {
                    if is_bookmarked(writer.connection, book, page)? {
                        let note = note_at(writer.connection, writer.local.profile(), book, page)?;
                        writer.set_bookmark(book, page, false)?;
                        removed.push(RemovedBookmark { book, page, note });
                    }
                }
                Ok(removed)
            })?;
            let pages = removed.iter().map(|item| (item.book, item.page)).collect();
            let undo = writer.undo_with(fields, UndoKind::BookmarkRemovals(removed));
            Ok((pages, undo))
        })
    }

    /// Marks the books, offering nothing to undo when each was already as marked.
    #[tracing::instrument(skip_all, fields(books = books.len(), is_read))]
    pub fn mark_books_undoable(
        &mut self,
        books: &[BookId],
        is_read: bool,
    ) -> Result<LibraryUndo, Error> {
        let (taken_off, fields) = self.capture(|writer| {
            let mut taken_off = BTreeSet::new();
            for &book in books {
                if is_read {
                    writer.set_read(book, true)?;
                } else if writer.mark_unread(book)? {
                    taken_off.insert(book);
                }
            }
            Ok(taken_off)
        })?;
        let changed = if is_read {
            fields.keys().filter_map(|key| key.book()).collect()
        } else {
            taken_off
        };
        let undone = if changed.is_empty() {
            BTreeMap::new()
        } else {
            fields
        };
        Ok(self.undo_with(undone, UndoKind::ReadMarks { changed }))
    }

    #[tracing::instrument(skip_all, fields(%series))]
    pub fn edit_series_undoable(
        &mut self,
        series: SeriesId,
        edits: SeriesEdits,
        fields: &[SeriesEditKey],
        cover_change: Option<&SeriesCoverChange>,
    ) -> Result<Option<LibraryUndo>, Error> {
        if !self.holds_series_books(series)? {
            return Ok(None);
        }
        let cover_before = match cover_change {
            Some(_) => series_cover::shown(self.connection, series)?,
            None => None,
        };
        let ((), written) = self.capture(|writer| {
            writer.edit_series_fields(series, edits, |key| fields.contains(&key))?;
            cover_change.map_or(Ok(()), |change| writer.change_series_cover(series, change))
        })?;
        let cover = Key::from(SeriesEditKey::Cover(series));
        let is_written = written.contains_key(&cover);
        let picture_brought = match brought_picture(cover_change, cover_before.as_ref()) {
            Some(name) if !is_written => Some(Box::new(BroughtPicture {
                series,
                name,
                waiting: self.covers_naming(name)?,
            })),
            _ => None,
        };
        Ok(Some(LibraryUndo {
            cover_before: cover_before.filter(|_| is_written),
            picture_brought,
            ..self.undo_with(written, UndoKind::SeriesDetails(series))
        }))
    }

    #[tracing::instrument(skip_all, fields(%series))]
    pub fn change_series_cover_undoable(
        &mut self,
        series: SeriesId,
        change: &SeriesCoverChange,
    ) -> Result<Option<LibraryUndo>, Error> {
        self.edit_series_undoable(series, SeriesEdits::default(), &[], Some(change))
    }

    fn holds_series_books(&self, series: SeriesId) -> Result<bool, Error> {
        Ok(series_overview(self.connection, series)?.is_some_and(|series| series.holds_books()))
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
            cover_before: None,
            picture_brought: None,
        }
    }

    pub(super) fn register_at(&self, key: Key) -> Result<Option<StoredRegister>, Error> {
        register::read(self.connection, &key.address(self.local.profile()))
    }

    pub(super) fn value_before(&self, key: Key) -> Result<PriorValue, Error> {
        let register = self.register_at(key)?;
        let value = register
            .as_ref()
            .and_then(|register| Value::from_cbor(&register.value).ok());
        if let Key::Latest(LatestKey::BookRead(book)) = key {
            let profile = self.local.profile();
            let reads_independently = matches!(value, Some(Value::Bool(_) | Value::Null));
            if profile != ProfileId::shared()
                && (!reads_independently
                    || read_inheritance::matches(
                        self.connection,
                        profile,
                        book,
                        register.as_ref(),
                    )?)
            {
                return Ok(PriorValue::InheritedRead(book));
            }
            return Ok(PriorValue::Written(match value {
                Some(Value::Bool(is_read)) => Value::Bool(is_read),
                _ => Value::Null,
            }));
        }
        Ok(PriorValue::Written(value.unwrap_or(Value::Null)))
    }

    #[must_use]
    pub const fn undo_profile(&self) -> ProfileId {
        self.local.profile()
    }

    #[must_use]
    pub fn is_in_undo_profile(&self, undo: &LibraryUndo) -> bool {
        self.undo_profile() == undo.profile
    }

    #[tracing::instrument(skip_all)]
    pub fn restore(&mut self, undo: &LibraryUndo) -> Result<RestoredChange, Error> {
        if !self.is_in_undo_profile(undo) {
            return Ok(RestoredChange::Unavailable);
        }
        if undo.is_bookmark_addition() {
            return Ok(if self.undo_bookmark_addition(undo)?.is_empty() {
                RestoredChange::Unavailable
            } else {
                RestoredChange::Restored
            });
        }
        if let UndoKind::ReadMarks { changed } = &undo.kind {
            return self.restore_marks(&undo.fields, changed);
        }
        for (&key, field) in &undo.fields {
            if !self.holds_as_left(key, field)? {
                return Ok(RestoredChange::Unavailable);
            }
        }
        if let Some(brought) = &undo.picture_brought
            && !self.can_take_away(brought)?
        {
            return Ok(RestoredChange::Unavailable);
        }
        if let Some(refused) = self.restore_conflict(&undo.kind)? {
            return Ok(refused);
        }
        if let UndoKind::BookmarkRemovals(removed) = &undo.kind {
            return self.guarded(|writer| {
                for bookmark in removed {
                    writer.set_bookmark(bookmark.book, bookmark.page, true)?;
                    if let Some(note) = &bookmark.note {
                        put_note(
                            writer.connection,
                            writer.local.profile(),
                            (bookmark.book, bookmark.page),
                            note,
                        )?;
                    }
                }
                Ok(RestoredChange::Restored)
            });
        }
        self.guarded(|writer| {
            if let Some(picture) = &undo.cover_before {
                series_cover::keep(writer.connection, picture)?;
            }
            if let Some(brought) = &undo.picture_brought {
                series_cover::take_away(writer.connection, brought.name)?;
            }
            undo.fields
                .iter()
                .try_for_each(|(&key, field)| writer.put_back(key, field))
        })?;
        Ok(RestoredChange::Restored)
    }

    /// Puts back each book still as the mark left it, unless none of those the mark changed is.
    fn restore_marks(
        &mut self,
        fields: &BTreeMap<Key, WrittenField>,
        changed: &BTreeSet<BookId>,
    ) -> Result<RestoredChange, Error> {
        let mut left_alone = BTreeSet::new();
        for (&key, field) in fields {
            if !self.holds_as_left(key, field)? {
                left_alone.extend(key.book());
            }
        }
        if changed.is_subset(&left_alone) {
            return Ok(RestoredChange::Unavailable);
        }
        for (&key, field) in fields {
            if key.book().is_some_and(|book| !left_alone.contains(&book)) {
                self.put_back(key, field)?;
            }
        }
        Ok(RestoredChange::Restored)
    }

    /// Whether the picture is still shown for the series it was brought to, and for none chosen since.
    fn can_take_away(&self, brought: &BroughtPicture) -> Result<bool, Error> {
        let is_shown = series_cover::shown(self.connection, brought.series)?
            .is_some_and(|shown| shown.name() == brought.name);
        Ok(is_shown
            && self
                .covers_naming(brought.name)?
                .iter()
                .all(|(series, chosen)| brought.waiting.get(series) == Some(chosen)))
    }

    /// Each series whose chosen cover is this picture, with when it was chosen.
    fn covers_naming(&self, name: PictureName) -> Result<BTreeMap<SeriesId, Stamp>, Error> {
        let mut chosen = BTreeMap::new();
        for series in series_cover::naming(self.connection, name)? {
            if let Some(register) = self.register_at(SeriesEditKey::Cover(series).into())? {
                chosen.insert(series, register.stamp);
            }
        }
        Ok(chosen)
    }

    fn holds_as_left(&self, key: Key, field: &WrittenField) -> Result<bool, Error> {
        Ok(self
            .register_at(key)?
            .is_some_and(|held| is_as_left(key, &held, &field.after)))
    }

    fn put_back(&mut self, key: Key, field: &WrittenField) -> Result<(), Error> {
        match &field.before {
            PriorValue::Written(value) => self.write(key, MergeClass::LastWriterWins, value),
            PriorValue::InheritedRead(book) => {
                self.guarded(|writer| writer.restore_inherited_mark(*book, &field.after))
            }
        }
    }

    #[tracing::instrument(skip_all)]
    pub fn undo_bookmark_addition(
        &mut self,
        undo: &LibraryUndo,
    ) -> Result<Vec<(BookId, u32)>, Error> {
        let UndoKind::BookmarkAdditions(added) = &undo.kind else {
            return Ok(Vec::new());
        };
        if !self.is_in_undo_profile(undo) {
            return Ok(Vec::new());
        }
        self.guarded(|writer| {
            let profile = writer.local.profile();
            let mut removed = Vec::new();
            for &(book, page) in added {
                let key = BookmarkKey::Deleted(BookmarkId::of(book, page)).into();
                let Some(written) = undo.fields.get(&key) else {
                    continue;
                };
                if writer
                    .register_at(key)?
                    .is_some_and(|kept| kept.matches(&written.after))
                    && is_bookmarked(writer.connection, book, page)?
                    && note_at(writer.connection, profile, book, page)?.is_none()
                {
                    writer.set_bookmark(book, page, false)?;
                    removed.push((book, page));
                }
            }
            Ok(removed)
        })
    }

    fn restore_inherited_mark(&mut self, book: BookId, undone: &Register) -> Result<(), Error> {
        let key = LatestKey::BookRead(book);
        let value = read_inheritance::shared_mark(self.connection, book)?;
        self.set(key, &value)?;
        let read = self
            .register_at(key.into())?
            .filter(|read| !read.matches(undone))
            .ok_or(Error::ReadInheritanceNotKept { book })?;
        let inherited = Register {
            class: MergeClass::LastWriterWins,
            stamp: self.local.stamp(self.now_unix_ms)?,
            value: Value::Text(read.fingerprint()).to_cbor(),
        };
        let address = crate::store::key::read_inheritance_address(self.local.profile(), book);
        if !register::upsert(self.connection, &address, &inherited, self.local.next_seq())? {
            return Err(Error::ReadInheritanceNotKept { book });
        }
        self.local.advance_seq_saturating();
        Ok(())
    }

    fn restore_conflict(&self, kind: &UndoKind) -> Result<Option<RestoredChange>, Error> {
        Ok(match kind {
            UndoKind::BookmarkRemovals(_)
            | UndoKind::BookmarkAdditions(_)
            | UndoKind::ReadMarks { .. } => None,
            UndoKind::SeriesDetails(series) => {
                (!self.holds_series_books(*series)?).then_some(RestoredChange::Unavailable)
            }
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
                        .is_none_or(|register| {
                            !matches!(Value::from_cbor(&register.value), Ok(Value::Text(kept)) if kept == *before)
                        })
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
