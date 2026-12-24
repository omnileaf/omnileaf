use std::{
    collections::{BTreeMap, BTreeSet, btree_map::Entry},
    path::{Path, PathBuf},
};

use omnileaf_sync_proto::{
    BookId, ContentDigest, FileDigest, Fingerprint, FingerprintKind, PagesDigest,
};
use rusqlite::{Connection, Row, params_from_iter, types::Value};

use crate::{
    Error,
    catalog::{
        BookFile, RootId,
        book_batches::BOOKS_PER_QUERY,
        native_path, removed_among,
        stored_id::{stored_id, stored_optional_id},
    },
};

const EVIDENCE_COLUMNS: &str = "SELECT asked.book_id, asked.root_id, asked.location,
        book.id IS NOT NULL AS is_held,
        book.pages_digest AS held_digest,
        reading.root_id AS reading_root, reading.location AS reading_location,
        other.root_id AS other_root, other.location AS other_location,
        other.pages_digest AS other_digest,
        coalesce(other.pages_digest_rev = other.rev, 0) AS other_tried,
        removed.book_id IS NOT NULL AS is_removed,
        kept.pages_digest AS kept_digest,
        EXISTS (
            SELECT 1 FROM book AS member
            WHERE member.content_fp = asked.content_fp AND member.pages_digest IS NOT NULL
                AND member.id != asked.book_id
        ) OR EXISTS (
            SELECT 1 FROM kept_book_pages AS gone
            WHERE gone.content_fp = asked.content_fp AND gone.book_id != asked.book_id
        ) AS has_members,
        own.book_id AS own_book,
        own.size_bytes AS own_size,
        own.modified_at_ms AS own_modified,
        own.pages_digest AS own_digest,
        coalesce(own.pages_digest_rev = own.rev, 0) AS own_tried,
        coalesce(own_book.content_fp = asked.content_fp, 0) AS own_in_group,
        coalesce(own.pages_unsettled, 0) AS own_unsettled,
        NOT EXISTS (
            SELECT 1 FROM book_file AS sibling
            WHERE sibling.book_id = own.book_id AND sibling.id != own.id
        ) AS own_alone
    FROM asked
    LEFT JOIN book ON book.id = asked.book_id
    LEFT JOIN book_file AS reading
        ON reading.id = (SELECT min(id) FROM book_file WHERE book_id = asked.book_id)
    LEFT JOIN book_file AS other ON other.id = (
        SELECT min(id) FROM book_file
        WHERE book_id = asked.book_id
            AND (root_id, location) IS NOT (asked.root_id, asked.location)
    )
    LEFT JOIN book_removed AS removed ON removed.book_id = asked.book_id
    LEFT JOIN kept_book_pages AS kept ON kept.book_id = asked.book_id
    LEFT JOIN book_file AS own ON own.root_id = asked.root_id AND own.location = asked.location
    LEFT JOIN book AS own_book ON own_book.id = own.book_id
    WHERE book.id IS NOT NULL OR removed.book_id IS NOT NULL OR kept.book_id IS NOT NULL
        OR own.book_id != asked.book_id OR has_members";
const MEMBERS_OF_GROUP: &str = "SELECT id FROM book
    WHERE content_fp = ?1 AND pages_digest IS NOT NULL AND id != ?2
    UNION
    SELECT book_id AS id FROM kept_book_pages WHERE content_fp = ?1 AND book_id != ?2";
const FILES_OF_BOOK: &str = "SELECT root_id, location, pages_digest,
        coalesce(pages_digest_rev = rev, 0) AS tried
    FROM book_file WHERE book_id = ?1 ORDER BY id";
const LEARN_FILE_DIGEST: &str = "UPDATE book_file
    SET pages_digest = ?3, pages_digest_rev = rev, pages_unsettled = 0
    WHERE root_id = ?1 AND location = ?2";
const UNSETTLE_FILE: &str = "UPDATE book_file
    SET pages_digest_rev = NULL, pages_unsettled = ?3
    WHERE root_id = ?1 AND location = ?2";
const UNSETTLE_OTHER_FILES: &str = "UPDATE book_file SET
        pages_unsettled = 1,
        pages_digest_rev = CASE WHEN pages_digest IS NULL THEN NULL ELSE pages_digest_rev END
    WHERE book_id = ?1 AND (root_id, location) IS NOT (?2, ?3) AND pages_digest IS NOT ?4";
const UNSETTLED_FILES: &str =
    "SELECT root_id, location, book_id FROM book_file WHERE pages_unsettled = 1";
const LEARN_BOOK_DIGEST: &str = "UPDATE book SET pages_digest = ?2 WHERE id = ?1";

/// Why a book's content digest could not be worked out.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DigestFailure {
    NotAsked,
    Unreachable,
    Unreadable,
    Damaged,
    Unsupported,
    /// The file no longer has the fingerprint asked about, whatever the catalog says of it.
    HoldsAnotherBook,
}

impl DigestFailure {
    const fn holds_until_the_file_changes(self) -> bool {
        match self {
            Self::NotAsked | Self::Unreachable | Self::Unreadable | Self::HoldsAnotherBook => false,
            Self::Damaged | Self::Unsupported => true,
        }
    }
}

/// A file filed provisionally under a book another file holds, because a digest could not be read then.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UnsettledFile {
    pub root: RootId,
    pub location: PathBuf,
    pub book: BookId,
}

#[derive(Clone, Debug)]
pub struct FileToIdentify {
    pub fingerprint: Fingerprint,
    pub file: BookFile,
}

/// The book each newly read file belongs to, with the digests learned on the way, to record with the files.
#[derive(Clone, Debug, Default)]
pub struct BookIdentities {
    files: BTreeMap<RootId, BTreeMap<PathBuf, FileIdentity>>,
    removed: BTreeSet<BookId>,
    verified: BTreeMap<BookId, ContentDigest>,
    unsettled_others: BTreeMap<BookId, (RootId, PathBuf, ContentDigest)>,
}

#[derive(Clone, Copy, Debug, Default)]
struct FileIdentity {
    book: Option<BookId>,
    learned: Option<Tried>,
    unsettled: Option<bool>,
    regrouped: bool,
    carries_state: bool,
}

impl BookIdentities {
    #[must_use]
    pub fn of(&self, fingerprint: &Fingerprint, file: &BookFile) -> BookId {
        self.identity(file.root, &file.location)
            .and_then(|identity| identity.book)
            .unwrap_or_else(|| BookId::local(fingerprint))
    }

    #[must_use]
    pub const fn removed(&self) -> &BTreeSet<BookId> {
        &self.removed
    }

    /// Whether the file left another book of its own fingerprint, so that book's reading state stays where it is: progress recorded under version 1 while a different content was provisionally merged there stays with version 1, and the split that content settles into starts empty.
    #[must_use]
    pub fn left_its_group_book(&self, file: &BookFile) -> bool {
        self.identity(file.root, &file.location)
            .is_some_and(|identity| identity.regrouped)
    }

    pub fn keep(&mut self, other: &Self) {
        for (root, files) in &other.files {
            let kept = self.files.entry(*root).or_default();
            for (location, identity) in files {
                kept.insert(location.clone(), *identity);
            }
        }
        self.verified.extend(other.verified.iter());
        self.unsettled_others.extend(
            other
                .unsettled_others
                .iter()
                .map(|(book, other)| (*book, other.clone())),
        );
    }

    /// Drops what was learned of a file that is not recorded yet, since its row still stands for the book it held before.
    pub fn hold_back(&mut self, file: &BookFile) {
        if let Some(files) = self.files.get_mut(&file.root) {
            files.remove(&file.location);
        }
    }

    fn identity(&self, root: RootId, location: &Path) -> Option<&FileIdentity> {
        self.files.get(&root).and_then(|files| files.get(location))
    }

    fn entry(&mut self, root: RootId, location: &Path) -> &mut FileIdentity {
        self.files
            .entry(root)
            .or_default()
            .entry(location.to_path_buf())
            .or_default()
    }

    fn file(&mut self, file: &BookFile, book: BookId) {
        self.entry(file.root, &file.location).book = Some(book);
    }

    fn learn(&mut self, root: RootId, location: &Path, tried: Tried) {
        self.entry(root, location).learned = Some(tried);
    }

    fn list_others_again(&mut self, v1: BookId, file: &BookFile, content: ContentDigest) {
        self.unsettled_others
            .insert(v1, (file.root, file.location.clone(), content));
    }

    fn unsettle(&mut self, file: &BookFile) {
        self.entry(file.root, &file.location).unsettled = Some(true);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Tried {
    Digest(ContentDigest),
    Refused,
}

#[derive(Clone, Debug)]
struct GroupFile {
    root: RootId,
    location: PathBuf,
    tried: Option<Tried>,
}

impl GroupFile {
    fn is(&self, file: &BookFile) -> bool {
        self.is_at(file.root, &file.location)
    }

    fn is_at(&self, root: RootId, location: &Path) -> bool {
        self.root == root && self.location == location
    }
}

#[derive(Clone, Debug, Default)]
struct Group {
    is_held: bool,
    verified: Option<ContentDigest>,
    reading: Option<GroupFile>,
    is_removed: bool,
    kept_digest: Option<ContentDigest>,
    has_members: bool,
    members: BTreeSet<BookId>,
    arrived: Vec<GroupFile>,
}

impl Group {
    fn is_verified(&self) -> bool {
        self.known_content().is_some() || self.has_members || !self.members.is_empty()
    }

    fn known_content(&self) -> Option<ContentDigest> {
        self.verified.or(self.kept_digest)
    }

    fn other_arrival(&self, file: &BookFile) -> Option<GroupFile> {
        self.arrived
            .iter()
            .find(|arrived| !arrived.is(file))
            .cloned()
    }

    fn claim(&mut self, file: &BookFile, tried: Option<Tried>) {
        let claimed = GroupFile {
            root: file.root,
            location: file.location.clone(),
            tried,
        };
        if self.reading.is_none() {
            self.reading = Some(claimed.clone());
        }
        self.is_held = true;
        self.arrived.push(claimed);
    }
}

#[derive(Clone, Debug, Default)]
struct AskedFile {
    other: Option<GroupFile>,
    own: Option<OwnFile>,
}

#[derive(Clone, Copy, Debug)]
struct OwnFile {
    book: BookId,
    tried: Option<Tried>,
    is_in_group: bool,
    is_unsettled: bool,
    is_alone: bool,
    settled_digest: Option<ContentDigest>,
}

impl OwnFile {
    fn was_settled_as_its_book_s_content(&self, fingerprint: &Fingerprint, v1: BookId) -> bool {
        let Some(settled) = self.settled_digest else {
            return false;
        };
        self.book != v1
            && self.is_in_group
            && self.is_alone
            && BookId::split(fingerprint, &settled).is_ok_and(|split| split == self.book)
    }
}

#[derive(Default)]
struct Evidence {
    groups: BTreeMap<BookId, Group>,
    asked: BTreeMap<(RootId, PathBuf), AskedFile>,
    read_now: BTreeMap<(RootId, PathBuf), Fingerprint>,
}

enum Holder {
    Nobody,
    Known(GroupFile, ContentDigest),
    Undecided(GroupFile, Unknown),
}

enum Unknown {
    AlreadyRefused,
    Now(DigestFailure),
}

/// Works out which book each newly read file belongs to, hashing only files whose fingerprint another file still has.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all, fields(files = files.len()))]
pub fn identify_books(
    connection: &Connection,
    files: &[FileToIdentify],
    mut digest: impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
) -> Result<BookIdentities, Error> {
    let mut evidence = Evidence {
        read_now: files
            .iter()
            .map(|file| {
                let place = (file.file.root, file.file.location.clone());
                (place, file.fingerprint)
            })
            .collect(),
        ..Evidence::default()
    };
    for batch in files.chunks(BOOKS_PER_QUERY) {
        evidence.read(connection, batch)?;
    }
    evidence.read_members(connection, files)?;
    let mut identities = BookIdentities::default();
    let mut resolved = Vec::with_capacity(files.len());
    for file in files {
        let book = evidence.resolve(connection, file, &mut digest, &mut identities)?;
        if book != BookId::local(&file.fingerprint) {
            identities.file(&file.file, book);
        }
        resolved.push(book);
    }
    for (file, book) in files.iter().zip(&resolved) {
        let (book, v1) = (*book, BookId::local(&file.fingerprint));
        if let Some(own) = evidence.own_of(&file.file) {
            let joined_by_another = own.book != v1
                && files.iter().zip(&resolved).any(|(other, other_book)| {
                    *other_book == own.book
                        && (other.file.root, &other.file.location)
                            != (file.file.root, &file.file.location)
                });
            if joined_by_another {
                identities
                    .entry(file.file.root, &file.file.location)
                    .carries_state = false;
            }
            let carries_state = identities
                .identity(file.file.root, &file.file.location)
                .is_some_and(|identity| identity.carries_state);
            if (own.book == v1 || own.is_in_group) && own.book != book && !carries_state {
                identities
                    .entry(file.file.root, &file.file.location)
                    .regrouped = true;
            }
            let identity = identities.entry(file.file.root, &file.file.location);
            if own.is_unsettled && identity.learned.is_none() && identity.unsettled.is_none() {
                identity.unsettled = Some(false);
            }
        }
    }
    let split: Vec<BookId> = resolved
        .iter()
        .zip(files)
        .filter(|(book, file)| **book != BookId::local(&file.fingerprint))
        .map(|(book, _)| *book)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let mut removed = if split.is_empty() {
        BTreeSet::new()
    } else {
        removed_among(connection, &split)?
    };
    for (file, book) in files.iter().zip(resolved) {
        let v1 = BookId::local(&file.fingerprint);
        if book == v1
            && evidence
                .groups
                .get(&v1)
                .is_some_and(|group| group.is_removed)
        {
            removed.insert(v1);
        }
    }
    identities.removed = removed;
    Ok(identities)
}

/// Lists the files filed provisionally under a book another file holds, to read and identify again; a file whose digest, or whose holder's digest, was remembered as damaged or unsupported is not listed and stays as it is until either file changes.
///
/// # Errors
///
/// Fails when the catalog cannot be read.
#[tracing::instrument(skip_all)]
pub fn unsettled_files(connection: &Connection) -> Result<Vec<UnsettledFile>, Error> {
    Ok(connection
        .prepare_cached(UNSETTLED_FILES)?
        .query_map([], |row| {
            Ok(UnsettledFile {
                root: RootId(row.get("root_id")?),
                location: native_path::stored_native_path(row, 1)?,
                book: stored_id(row, "book_id")?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

pub(crate) fn record_learned_digests(
    connection: &Connection,
    identities: &BookIdentities,
) -> Result<(), Error> {
    let unsettled: Vec<(RootId, &Path, bool)> = identities
        .files
        .iter()
        .flat_map(|(root, files)| {
            files.iter().filter_map(|(location, identity)| {
                identity
                    .unsettled
                    .filter(|_| identity.learned.is_none())
                    .map(|unsettled| (*root, location.as_path(), unsettled))
            })
        })
        .collect();
    if !unsettled.is_empty() {
        let mut unsettle = connection.prepare_cached(UNSETTLE_FILE)?;
        for (root, location, is_unsettled) in unsettled {
            unsettle.execute((root.0, native_path::to_bytes(location), is_unsettled))?;
        }
    }
    if !identities.unsettled_others.is_empty() {
        let mut unsettle = connection.prepare_cached(UNSETTLE_OTHER_FILES)?;
        for (book, (root, location, digest)) in &identities.unsettled_others {
            unsettle.execute((
                book.as_bytes(),
                root.0,
                native_path::to_bytes(location),
                digest.as_bytes(),
            ))?;
        }
    }
    let learned: Vec<(RootId, &Path, Tried)> = identities
        .files
        .iter()
        .flat_map(|(root, files)| {
            files.iter().filter_map(|(location, identity)| {
                identity
                    .learned
                    .map(|tried| (*root, location.as_path(), tried))
            })
        })
        .collect();
    if !learned.is_empty() {
        let mut learn = connection.prepare_cached(LEARN_FILE_DIGEST)?;
        for (root, location, tried) in learned {
            let digest = match tried {
                Tried::Digest(digest) => Some(digest.as_bytes().to_vec()),
                Tried::Refused => None,
            };
            learn.execute((root.0, native_path::to_bytes(location), digest))?;
        }
    }
    if !identities.verified.is_empty() {
        let mut learn = connection.prepare_cached(LEARN_BOOK_DIGEST)?;
        for (book, digest) in &identities.verified {
            learn.execute((book.as_bytes(), digest.as_bytes()))?;
        }
    }
    Ok(())
}

impl Evidence {
    fn read(&mut self, connection: &Connection, files: &[FileToIdentify]) -> Result<(), Error> {
        let mut statement = connection.prepare_cached(&evidence_of(files.len()))?;
        let parameters = files.iter().flat_map(|file| {
            [
                Value::from(BookId::local(&file.fingerprint).as_bytes().to_vec()),
                Value::from(file.file.root.0),
                Value::from(native_path::to_bytes(&file.file.location)),
                Value::from(file.fingerprint.as_bytes().to_vec()),
            ]
        });
        let mut rows = statement.query(params_from_iter(parameters))?;
        while let Some(row) = rows.next()? {
            self.note(row, files)?;
        }
        Ok(())
    }

    fn read_members(
        &mut self,
        connection: &Connection,
        files: &[FileToIdentify],
    ) -> Result<(), Error> {
        let flagged: Vec<(BookId, Fingerprint)> = files
            .iter()
            .map(|file| (BookId::local(&file.fingerprint), file.fingerprint))
            .filter(|(v1, _)| self.groups.get(v1).is_some_and(|group| group.has_members))
            .collect::<BTreeMap<_, _>>()
            .into_iter()
            .collect();
        if flagged.is_empty() {
            return Ok(());
        }
        let mut statement = connection.prepare_cached(MEMBERS_OF_GROUP)?;
        for (v1, fingerprint) in flagged {
            let members = statement
                .query_map((fingerprint.as_bytes(), v1.as_bytes()), |row| {
                    stored_id::<BookId>(row, "id")
                })?
                .collect::<Result<BTreeSet<_>, _>>()?;
            if let Some(group) = self.groups.get_mut(&v1) {
                group.members.extend(members);
            }
        }
        Ok(())
    }

    fn note(&mut self, row: &Row<'_>, files: &[FileToIdentify]) -> Result<(), Error> {
        let v1: Option<BookId> = stored_optional_id(row, "book_id")?;
        let root = RootId(row.get("root_id")?);
        let location = native_path::stored_native_path(row, 2)?;
        let (Some(v1), Some(asked)) = (
            v1,
            files
                .iter()
                .find(|file| file.file.root == root && file.file.location == location),
        ) else {
            return Ok(());
        };
        let kind = asked.fingerprint.kind();
        if let Entry::Vacant(group) = self.groups.entry(v1) {
            group.insert(Group {
                is_held: row.get("is_held")?,
                verified: stored_digest(row, "held_digest", kind)?,
                reading: group_file(row, "reading_root", 6, None)?,
                is_removed: row.get("is_removed")?,
                kept_digest: stored_digest(row, "kept_digest", kind)?,
                has_members: row.get("has_members")?,
                members: BTreeSet::new(),
                arrived: Vec::new(),
            });
        }
        let other_tried = tried(row, "other_tried", "other_digest", kind)?;
        let own = match stored_optional_id::<BookId>(row, "own_book")? {
            Some(book) => {
                let size: Option<i64> = row.get("own_size")?;
                let modified: Option<i64> = row.get("own_modified")?;
                let unchanged = size.and_then(|size| u64::try_from(size).ok())
                    == Some(asked.file.size_bytes)
                    && modified == Some(asked.file.modified_at_ms);
                Some(OwnFile {
                    book,
                    tried: if unchanged {
                        tried(row, "own_tried", "own_digest", kind)?
                    } else {
                        None
                    },
                    is_in_group: row.get("own_in_group")?,
                    is_unsettled: row.get("own_unsettled")?,
                    is_alone: row.get("own_alone")?,
                    settled_digest: stored_digest(row, "own_digest", kind)?,
                })
            }
            None => None,
        };
        self.asked.insert(
            (root, location),
            AskedFile {
                other: group_file(row, "other_root", 8, other_tried)?,
                own,
            },
        );
        Ok(())
    }

    fn own_of(&self, file: &BookFile) -> Option<OwnFile> {
        self.asked
            .get(&(file.root, file.location.clone()))
            .and_then(|asked| asked.own)
    }

    fn resolve(
        &mut self,
        connection: &Connection,
        newcomer: &FileToIdentify,
        digest: &mut impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
        identities: &mut BookIdentities,
    ) -> Result<BookId, Error> {
        let fingerprint = &newcomer.fingerprint;
        let file = &newcomer.file;
        let v1 = BookId::local(fingerprint);
        let asked = self
            .asked
            .get(&(file.root, file.location.clone()))
            .cloned()
            .unwrap_or_default();
        let own_member = asked
            .own
            .filter(|own| own.is_in_group && own.book != v1)
            .map(|own| own.book);
        let is_v1_file = asked.own.is_some_and(|own| own.book == v1);
        let own_tried = asked.own.and_then(|own| own.tried);
        let provisional = own_member.unwrap_or(v1);
        let group = self.groups.entry(v1).or_default();
        group.members.extend(own_member);
        let other = asked.other.or_else(|| group.other_arrival(file));
        let is_reading = group
            .reading
            .as_ref()
            .is_some_and(|reading| reading.is(file));
        let has_unknown_content = group.known_content().is_none();
        let holder = match other {
            Some(first) if has_unknown_content && group.is_held && !is_reading => {
                let arrived = group.other_arrival(file);
                Some(self.holder(connection, newcomer, first, arrived, digest)?)
            }
            Some(_) => None,
            None => Some(Holder::Nobody),
        };
        let group = self.groups.entry(v1).or_default();
        match holder {
            Some(Holder::Nobody) => {
                if !group.is_verified() {
                    if !is_v1_file {
                        group.claim(file, None);
                    }
                    return Ok(v1);
                }
                let Some(content) = learn_digest(newcomer, own_tried, digest, identities) else {
                    return Ok(provisional);
                };
                if is_v1_file && has_unknown_content {
                    mark_version_one(group, identities, v1, content);
                    return Ok(v1);
                }
                let placing = Placing::new(fingerprint, content, file, provisional);
                Ok(placing.place_carrying(asked.own, true, group, identities))
            }
            Some(Holder::Undecided(other, unknown)) => {
                remember_holder_failure(&other, file, &unknown, identities);
                Ok(provisional)
            }
            Some(Holder::Known(other, holder_digest)) => {
                identities.learn(other.root, &other.location, Tried::Digest(holder_digest));
                mark_version_one(group, identities, v1, holder_digest);
                let Some(content) = learn_digest(newcomer, own_tried, digest, identities) else {
                    return Ok(provisional);
                };
                Ok(place(
                    fingerprint,
                    content,
                    group,
                    file,
                    provisional,
                    identities,
                ))
            }
            None if is_reading && has_unknown_content => {
                let Ok(content) =
                    tried_digest(file.root, &file.location, fingerprint, own_tried, digest)
                else {
                    return Ok(v1);
                };
                identities.learn(file.root, &file.location, Tried::Digest(content));
                mark_version_one(group, identities, v1, content);
                identities.list_others_again(v1, file, content);
                Ok(v1)
            }
            None => {
                let Some(content) = learn_digest(newcomer, own_tried, digest, identities) else {
                    return Ok(provisional);
                };
                let placing = Placing::new(fingerprint, content, file, provisional);
                let book = placing.place_carrying(asked.own, false, group, identities);
                if is_reading && book == v1 && own_tried.is_none() {
                    identities.list_others_again(v1, file, content);
                }
                Ok(book)
            }
        }
    }

    /// Finds a file that still has the newcomer's fingerprint, passing over each one whose row is out of date.
    fn holder(
        &self,
        connection: &Connection,
        newcomer: &FileToIdentify,
        first: GroupFile,
        arrived: Option<GroupFile>,
        digest: &mut impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
    ) -> Result<Holder, Error> {
        let mut look_at =
            |file: GroupFile| match self.holder_digest(&file, &newcomer.fingerprint, digest) {
                Ok(content) => Holder::Known(file, content),
                Err(Unknown::Now(DigestFailure::HoldsAnotherBook)) => Holder::Nobody,
                Err(unknown) => Holder::Undecided(file, unknown),
            };
        let (root, location) = (first.root, first.location.clone());
        let found = look_at(first);
        if !matches!(found, Holder::Nobody) {
            return Ok(found);
        }
        let others = files_of_group(connection, &newcomer.fingerprint)?
            .into_iter()
            .filter(|other| !other.is_at(root, &location) && !other.is(&newcomer.file));
        for other in others.chain(arrived) {
            let found = look_at(other);
            if !matches!(found, Holder::Nobody) {
                return Ok(found);
            }
        }
        Ok(Holder::Nobody)
    }

    fn holder_digest(
        &self,
        holder: &GroupFile,
        fingerprint: &Fingerprint,
        digest: &mut impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
    ) -> Result<ContentDigest, Unknown> {
        let is_read_as_another = self
            .read_now
            .get(&(holder.root, holder.location.clone()))
            .is_some_and(|now| now != fingerprint);
        if is_read_as_another && !matches!(holder.tried, Some(Tried::Digest(_))) {
            return Err(Unknown::Now(DigestFailure::HoldsAnotherBook));
        }
        tried_digest(
            holder.root,
            &holder.location,
            fingerprint,
            holder.tried,
            digest,
        )
    }
}

struct Placing<'a> {
    fingerprint: &'a Fingerprint,
    content: ContentDigest,
    file: &'a BookFile,
    provisional: BookId,
}

impl<'a> Placing<'a> {
    const fn new(
        fingerprint: &'a Fingerprint,
        content: ContentDigest,
        file: &'a BookFile,
        provisional: BookId,
    ) -> Self {
        Self {
            fingerprint,
            content,
            file,
            provisional,
        }
    }

    /// Places the file and lets it carry its book's state only when it was settled as that book's content, is the book's only file, and moves to a book of its own.
    fn place_carrying(
        &self,
        own: Option<OwnFile>,
        holds_version_one_alone: bool,
        group: &mut Group,
        identities: &mut BookIdentities,
    ) -> BookId {
        let v1 = BookId::local(self.fingerprint);
        let joins_a_member = BookId::split(self.fingerprint, &self.content)
            .is_ok_and(|split| group.members.contains(&split));
        let was_its_book_s_content = own.is_some_and(|own| {
            (holds_version_one_alone
                && own.book == v1
                && own.settled_digest == group.known_content())
                || own.was_settled_as_its_book_s_content(self.fingerprint, v1)
        });
        let book = place(
            self.fingerprint,
            self.content,
            group,
            self.file,
            self.provisional,
            identities,
        );
        if was_its_book_s_content
            && book != v1
            && own.is_none_or(|own| own.book != book)
            && !joins_a_member
        {
            identities
                .entry(self.file.root, &self.file.location)
                .carries_state = true;
        }
        book
    }
}

fn place(
    fingerprint: &Fingerprint,
    content: ContentDigest,
    group: &mut Group,
    file: &BookFile,
    provisional: BookId,
    identities: &mut BookIdentities,
) -> BookId {
    let v1 = BookId::local(fingerprint);
    if group.known_content() == Some(content) {
        if group.verified.is_none() {
            group.claim(file, Some(Tried::Digest(content)));
            mark_version_one(group, identities, v1, content);
        }
        return v1;
    }
    let split = match BookId::split(fingerprint, &content) {
        Ok(split) => split,
        Err(error) => {
            tracing::warn!(%error, "a book's content digest does not suit its fingerprint");
            return provisional;
        }
    };
    if group.members.contains(&split) {
        identities.verified.insert(split, content);
        return split;
    }
    if group.known_content().is_none() && (group.is_held || !group.is_removed) {
        group.claim(file, Some(Tried::Digest(content)));
        mark_version_one(group, identities, v1, content);
        return v1;
    }
    if group.known_content().is_none() {
        return v1;
    }
    group.members.insert(split);
    identities.verified.insert(split, content);
    split
}

fn mark_version_one(
    group: &mut Group,
    identities: &mut BookIdentities,
    v1: BookId,
    content: ContentDigest,
) {
    group.verified = Some(content);
    identities.verified.insert(v1, content);
}

fn learn_digest(
    newcomer: &FileToIdentify,
    tried: Option<Tried>,
    digest: &mut impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
    identities: &mut BookIdentities,
) -> Option<ContentDigest> {
    let FileToIdentify { fingerprint, file } = newcomer;
    match tried_digest(file.root, &file.location, fingerprint, tried, digest) {
        Ok(content) => {
            identities.learn(file.root, &file.location, Tried::Digest(content));
            Some(content)
        }
        Err(unknown) => {
            remember_failure(file, &unknown, identities);
            None
        }
    }
}

fn tried_digest(
    root: RootId,
    location: &Path,
    fingerprint: &Fingerprint,
    tried: Option<Tried>,
    digest: &mut impl FnMut(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
) -> Result<ContentDigest, Unknown> {
    match tried {
        Some(Tried::Digest(content)) => Ok(content),
        Some(Tried::Refused) => Err(Unknown::AlreadyRefused),
        None => digest(root, location, fingerprint).map_err(Unknown::Now),
    }
}

fn remember_failure(file: &BookFile, unknown: &Unknown, identities: &mut BookIdentities) {
    match unknown {
        Unknown::Now(DigestFailure::NotAsked) | Unknown::AlreadyRefused => {}
        Unknown::Now(failure) if failure.holds_until_the_file_changes() => {
            identities.learn(file.root, &file.location, Tried::Refused);
        }
        Unknown::Now(_) => identities.unsettle(file),
    }
}

fn remember_holder_failure(
    holder: &GroupFile,
    newcomer: &BookFile,
    unknown: &Unknown,
    identities: &mut BookIdentities,
) {
    match unknown {
        Unknown::Now(DigestFailure::NotAsked) | Unknown::AlreadyRefused => {}
        Unknown::Now(failure) if failure.holds_until_the_file_changes() => {
            identities.learn(holder.root, &holder.location, Tried::Refused);
        }
        Unknown::Now(_) => identities.unsettle(newcomer),
    }
}

fn files_of_group(
    connection: &Connection,
    fingerprint: &Fingerprint,
) -> Result<Vec<GroupFile>, Error> {
    Ok(connection
        .prepare_cached(FILES_OF_BOOK)?
        .query_map([BookId::local(fingerprint).as_bytes()], |row| {
            Ok(GroupFile {
                root: RootId(row.get("root_id")?),
                location: native_path::stored_native_path(row, 1)?,
                tried: tried(row, "tried", "pages_digest", fingerprint.kind())?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

fn group_file(
    row: &Row<'_>,
    root_column: &str,
    location_column: usize,
    tried: Option<Tried>,
) -> rusqlite::Result<Option<GroupFile>> {
    let Some(root) = row.get::<_, Option<i64>>(root_column)? else {
        return Ok(None);
    };
    Ok(Some(GroupFile {
        root: RootId(root),
        location: native_path::stored_native_path(row, location_column)?,
        tried,
    }))
}

fn tried(
    row: &Row<'_>,
    tried_column: &str,
    digest_column: &str,
    kind: FingerprintKind,
) -> rusqlite::Result<Option<Tried>> {
    if !row.get::<_, bool>(tried_column)? {
        return Ok(None);
    }
    Ok(Some(
        stored_digest(row, digest_column, kind)?.map_or(Tried::Refused, Tried::Digest),
    ))
}

fn stored_digest(
    row: &Row<'_>,
    column: &str,
    kind: FingerprintKind,
) -> rusqlite::Result<Option<ContentDigest>> {
    let Some(bytes) = row.get::<_, Option<Vec<u8>>>(column)? else {
        return Ok(None);
    };
    let Ok(bytes) = <[u8; 32]>::try_from(bytes) else {
        return Ok(None);
    };
    Ok(Some(match kind {
        FingerprintKind::Pmf1 | FingerprintKind::Dir1 => PagesDigest::from(bytes).into(),
        FingerprintKind::Raw1 => FileDigest::from(bytes).into(),
    }))
}

fn evidence_of(count: usize) -> String {
    let asked = vec!["(?, ?, ?, ?)"; count].join(", ");
    format!(
        "WITH asked (book_id, root_id, location, content_fp) AS (VALUES {asked}) {EVIDENCE_COLUMNS}"
    )
}

#[cfg(test)]
mod tests {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    use omnileaf_sync_proto::ImageEntry;
    use rusqlite::trace::{TraceEvent, TraceEventCodes};

    use super::*;
    use crate::{
        Database,
        catalog::{
            BookDetails, NewRoot, NewSeries, RootKind, RootLocator, ScannedBook, add_root,
            record_identified_books,
        },
        connection::open_writer,
        scratch::ScratchLibrary,
    };

    const MODIFIED_AT_MS: i64 = 1_780_000_000_000;
    const RECORDING_THREE_NEW_BOOKS: usize = 86;
    const RECORDING_THREE_CHANGED_BOOKS: usize = 51;
    const DISTINCT_BOOKS: u32 = 100;
    const COPIES: u32 = 40;
    const COPIES_LOOKUPS: usize = 5;
    const RECORDING_COPIES_NEW: usize = 3819;
    const RECORDING_COPIES_CHANGED: usize = 2065;

    #[test]
    fn reads_what_identifies_a_book_through_the_keys_of_its_book_its_file_and_its_removal() {
        let scratch = ScratchLibrary::new("identify-books-plan");

        let plan = scratch.query_plan(&evidence_of(1));

        assert_eq!(
            plan,
            [
                "CO-ROUTINE asked",
                "SCAN CONSTANT ROW",
                "SCAN asked",
                "SEARCH book USING PRIMARY KEY (id=?) LEFT-JOIN",
                "SEARCH reading USING INTEGER PRIMARY KEY (rowid=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 5",
                "SEARCH book_file USING COVERING INDEX book_file_by_book (book_id=?)",
                "SEARCH other USING INTEGER PRIMARY KEY (rowid=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 6",
                "SEARCH book_file USING INDEX book_file_by_book (book_id=?)",
                "SEARCH removed USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "SEARCH kept USING PRIMARY KEY (book_id=?) LEFT-JOIN",
                "SEARCH own USING INDEX sqlite_autoindex_book_file_1 (root_id=? AND location=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH member USING COVERING INDEX book_by_digested_content (content_fp=?)",
                "CORRELATED SCALAR SUBQUERY 3",
                "SEARCH gone USING COVERING INDEX kept_book_pages_by_content (content_fp=?)",
                "SEARCH own_book USING PRIMARY KEY (id=?) LEFT-JOIN",
                "CORRELATED SCALAR SUBQUERY 2",
                "SEARCH member USING COVERING INDEX book_by_digested_content (content_fp=?)",
                "CORRELATED SCALAR SUBQUERY 3",
                "SEARCH gone USING COVERING INDEX kept_book_pages_by_content (content_fp=?)",
                "CORRELATED SCALAR SUBQUERY 4",
                "SEARCH sibling USING COVERING INDEX book_file_by_book (book_id=?)",
            ]
        );
    }

    #[test]
    fn lists_the_unsettled_files_from_an_index_holding_only_them() {
        let scratch = ScratchLibrary::new("unsettled-files-plan");

        let plan = scratch.query_plan(UNSETTLED_FILES);

        assert_eq!(
            plan,
            ["SCAN book_file USING COVERING INDEX book_file_unsettled"]
        );
    }

    #[test]
    fn lists_the_files_of_a_book_through_their_book_s_index() {
        let scratch = ScratchLibrary::new("files-of-group-plan");

        let plan = scratch.query_plan(FILES_OF_BOOK);

        assert_eq!(
            plan,
            ["SEARCH book_file USING INDEX book_file_by_book (book_id=?)"]
        );
    }

    #[test]
    fn lists_the_split_and_removed_books_of_a_group_through_their_content_indexes() {
        let scratch = ScratchLibrary::new("group-members-plan");

        let plan = scratch.query_plan(MEMBERS_OF_GROUP);

        assert_eq!(
            plan,
            [
                "MERGE (UNION)",
                "LEFT",
                "SEARCH book USING COVERING INDEX book_by_digested_content (content_fp=?)",
                "RIGHT",
                "SEARCH kept_book_pages USING COVERING INDEX kept_book_pages_by_content (content_fp=?)",
            ]
        );
    }

    #[test]
    fn invariant_an_ordinary_scan_hashes_nothing_and_runs_no_extra_statement() {
        let scratch = ScratchLibrary::new("identify-books-statements");
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = open_writer(&scratch.config).unwrap();
        let root = {
            let transaction = connection.transaction().unwrap();
            let root = add_root(
                &transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                    added_at_ms: MODIFIED_AT_MS,
                },
            )
            .unwrap();
            transaction.commit().unwrap();
            root
        };
        let new: Vec<ScannedBook> = (1..=3)
            .map(|number| scanned(root, number, MODIFIED_AT_MS))
            .collect();
        let changed: Vec<ScannedBook> = (1..=3)
            .map(|number| scanned(root, number, MODIFIED_AT_MS + 1))
            .collect();

        let removed_lookup = statements_run(&mut connection, |connection| {
            let books: Vec<BookId> = new
                .iter()
                .map(|book| BookId::local(&book.fingerprint))
                .collect();
            removed_among(connection, &books).unwrap();
        });
        let new_run = identify_and_record(&mut connection, &new, digest_nothing);
        let changed_run = identify_and_record(&mut connection, &changed, digest_nothing);

        assert_eq!(
            (new_run, changed_run),
            (
                (removed_lookup, RECORDING_THREE_NEW_BOOKS),
                (removed_lookup, RECORDING_THREE_CHANGED_BOOKS)
            )
        );
    }

    #[test]
    fn invariant_a_scan_with_copies_records_nothing_until_digests_are_asked_for() {
        let scratch = ScratchLibrary::new("identify-copies-statements");
        drop(Database::open(&scratch.config).unwrap());
        let mut connection = open_writer(&scratch.config).unwrap();
        let root = {
            let transaction = connection.transaction().unwrap();
            let root = add_root(
                &transaction,
                &NewRoot {
                    kind: RootKind::Linked,
                    locator: RootLocator::Path(PathBuf::from("/media/Comics")),
                    added_at_ms: MODIFIED_AT_MS,
                },
            )
            .unwrap();
            transaction.commit().unwrap();
            root
        };
        let library = |modified_at_ms| -> Vec<ScannedBook> {
            (1..=DISTINCT_BOOKS)
                .map(|number| copy_of(root, number, number, modified_at_ms))
                .chain(
                    (DISTINCT_BOOKS + 1..=DISTINCT_BOOKS + COPIES)
                        .map(|series| copy_of(root, 1, series, modified_at_ms)),
                )
                .collect()
        };

        let new_run = identify_and_record(&mut connection, &library(MODIFIED_AT_MS), not_asked);
        let changed_run =
            identify_and_record(&mut connection, &library(MODIFIED_AT_MS + 1), not_asked);

        assert_eq!(
            (new_run, changed_run),
            (
                (COPIES_LOOKUPS, RECORDING_COPIES_NEW),
                (COPIES_LOOKUPS, RECORDING_COPIES_CHANGED)
            )
        );
        assert!(unsettled_files(&connection).unwrap().is_empty());
    }

    fn digest_nothing(
        _: RootId,
        location: &Path,
        _: &Fingerprint,
    ) -> Result<ContentDigest, DigestFailure> {
        panic!(
            "digested {} though nobody else holds it",
            location.display()
        )
    }

    fn not_asked(_: RootId, _: &Path, _: &Fingerprint) -> Result<ContentDigest, DigestFailure> {
        Err(DigestFailure::NotAsked)
    }

    fn copy_of(root: RootId, crc32: u32, series: u32, modified_at_ms: i64) -> ScannedBook {
        let series = format!("Sample Series {series:03}");
        ScannedBook {
            series: NewSeries::local(&series, MODIFIED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry { crc32, size: 100 }]).unwrap(),
            title: "Volume 01".to_owned(),
            added_at_ms: MODIFIED_AT_MS,
            page_count: 1,
            details: BookDetails::default(),
            file: BookFile {
                root,
                location: PathBuf::from(format!("{series}/Volume 01.cbz")),
                size_bytes: 100,
                modified_at_ms,
            },
            numbering: None,
            name_language: None,
        }
    }

    fn identify_and_record(
        connection: &mut Connection,
        books: &[ScannedBook],
        digest: fn(RootId, &Path, &Fingerprint) -> Result<ContentDigest, DigestFailure>,
    ) -> (usize, usize) {
        let files: Vec<FileToIdentify> = books
            .iter()
            .map(|book| FileToIdentify {
                fingerprint: book.fingerprint,
                file: book.file.clone(),
            })
            .collect();
        let mut identities = BookIdentities::default();
        let identifying = statements_run(connection, |connection| {
            identities = identify_books(connection, &files, digest).unwrap();
        });
        let recording = statements_run(connection, |connection| {
            let transaction = connection.transaction().unwrap();
            record_identified_books(&transaction, books, &identities).unwrap();
            transaction.commit().unwrap();
        });
        (identifying, recording)
    }

    fn statements_run(connection: &mut Connection, work: impl FnOnce(&mut Connection)) -> usize {
        let count = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&count);
        connection
            .trace_v2(
                TraceEventCodes::SQLITE_TRACE_PROFILE,
                Some(move |_: TraceEvent<'_>| {
                    counted.fetch_add(1, Ordering::SeqCst);
                }),
            )
            .unwrap();
        work(connection);
        connection
            .trace_v2(
                TraceEventCodes::SQLITE_TRACE_PROFILE,
                None::<fn(TraceEvent<'_>)>,
            )
            .unwrap();
        count.load(Ordering::SeqCst)
    }

    fn scanned(root: RootId, number: u32, modified_at_ms: i64) -> ScannedBook {
        let series = format!("Sample Series {number:02}");
        ScannedBook {
            series: NewSeries::local(&series, MODIFIED_AT_MS).unwrap(),
            named_series: None,
            fingerprint: Fingerprint::pmf1([ImageEntry {
                crc32: number,
                size: 100,
            }])
            .unwrap(),
            title: "Volume 01".to_owned(),
            added_at_ms: MODIFIED_AT_MS,
            page_count: 1,
            details: BookDetails::default(),
            file: BookFile {
                root,
                location: PathBuf::from(format!("{series}/Volume 01.cbz")),
                size_bytes: 100,
                modified_at_ms,
            },
            numbering: None,
            name_language: None,
        }
    }
}
