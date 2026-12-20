use std::{fmt, str::FromStr};

use uuid::{Uuid, Variant};

use crate::{ContentDigest, Fingerprint, FingerprintKind, Hlc, NodeId, norm};

const ENTITY_ID_CONTEXT: &str = "omnileaf.app 2026-09 entity-id v1";
const DERIVED_VERSION: usize = 8;
const LOCAL_BOOK_KEY: KeyName = KeyName::new("book.local.v1");
const SPLIT_BOOK_KEY: KeyName = KeyName::new("book.split.v1");
const LOCAL_SERIES_KEY: KeyName = KeyName::new("series.local.v1");
const FOLDER_SERIES_KEY: KeyName = KeyName::new("series.folder.v1");
const NAMED_SERIES_KEY: KeyName = KeyName::new("series.named.v1");
const CATEGORY_KEY: KeyName = KeyName::new("category.v1");
const TAG_KEY: KeyName = KeyName::new("tag.v1");
const MINTED_TAG_KEY: KeyName = KeyName::new("tag.minted.v1");
const MINTED_CATEGORY_KEY: KeyName = KeyName::new("category.minted.v1");
const CATEGORY_MEMBERSHIP_PREFIX: &str = "cat.";
const TAG_MEMBERSHIP_PREFIX: &str = "tag.";
const ID_HEX_LENGTH: usize = 32;
const BOOKMARK_KEY: KeyName = KeyName::new("bookmark.v1");
const LOCAL_SOURCE_KEY: KeyName = KeyName::new("source.local.v1");
const DEFAULT_PROFILE_KEY: KeyName = KeyName::new("profile.default.v1");
const SHARED_PROFILE_KEY: KeyName = KeyName::new("profile.shared.v1");

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum KeyError {
    #[error(
        "derive an entity id: a natural key part of {length} bytes does not fit its 32-bit length prefix"
    )]
    PartTooLong { length: usize },
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum SplitError {
    #[error(
        "derive a split book id: a {fingerprint:?} book is told apart by the other kind of content digest"
    )]
    WrongDigest { fingerprint: FingerprintKind },
}

#[derive(Debug, thiserror::Error)]
pub enum IdError {
    #[error("parse an entity id: the text is not a UUID")]
    Malformed(#[source] uuid::Error),
    #[error("read an entity id: {length} bytes where an id has 16")]
    WrongLength { length: usize },
    #[error("read an entity id: a version {version} UUID where a derived id has version 8")]
    NotDerived { version: usize },
    #[error("read an entity id: a UUID of a variant other than RFC 9562's")]
    WrongVariant,
}

macro_rules! entity_id {
    ($name:ident) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub struct $name(Uuid);

        impl $name {
            #[must_use]
            pub const fn as_bytes(&self) -> &[u8; 16] {
                self.0.as_bytes()
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::Display::fmt(&self.0.hyphenated(), f)
            }
        }

        impl FromStr for $name {
            type Err = IdError;

            fn from_str(text: &str) -> Result<Self, IdError> {
                let uuid = Uuid::parse_str(text).map_err(IdError::Malformed)?;
                derived(uuid).map(Self)
            }
        }

        impl TryFrom<&[u8]> for $name {
            type Error = IdError;

            fn try_from(bytes: &[u8]) -> Result<Self, IdError> {
                let uuid = Uuid::from_slice(bytes).map_err(|_| IdError::WrongLength {
                    length: bytes.len(),
                })?;
                derived(uuid).map(Self)
            }
        }
    };
}

entity_id!(BookId);
entity_id!(SeriesId);
entity_id!(CategoryId);
entity_id!(TagId);
entity_id!(BookmarkId);
entity_id!(SourceId);
entity_id!(ProfileId);

impl BookId {
    #[must_use]
    pub fn local(fingerprint: &Fingerprint) -> Self {
        Self(
            NaturalKey::new(LOCAL_BOOK_KEY)
                .fixed_part(fingerprint.as_bytes())
                .id(),
        )
    }

    /// The ID of a book whose content differs from the book that already holds its version-1 fingerprint's ID: the entity-id derivation under `book.split.v1` over two 32-byte parts, that fingerprint and then the book's content digest, which must be pages for pmf1 and dir1 and file for raw1.
    pub fn split(fingerprint: &Fingerprint, content: &ContentDigest) -> Result<Self, SplitError> {
        match (fingerprint.kind(), content) {
            (FingerprintKind::Pmf1 | FingerprintKind::Dir1, ContentDigest::Pages(_))
            | (FingerprintKind::Raw1, ContentDigest::File(_)) => Ok(Self(
                NaturalKey::new(SPLIT_BOOK_KEY)
                    .fixed_part(fingerprint.as_bytes())
                    .fixed_part(content.as_bytes())
                    .id(),
            )),
            (kind @ (FingerprintKind::Pmf1 | FingerprintKind::Dir1), ContentDigest::File(_))
            | (kind @ FingerprintKind::Raw1, ContentDigest::Pages(_)) => {
                Err(SplitError::WrongDigest { fingerprint: kind })
            }
        }
    }
}

impl SeriesId {
    pub fn local(folder_name: &str) -> Result<Self, KeyError> {
        let key = NaturalKey::new(LOCAL_SERIES_KEY).part(norm(folder_name).as_bytes())?;
        Ok(Self(key.id()))
    }

    pub fn folder<P: AsRef<str>>(
        linked_folder_name: &str,
        series_location: &[P],
    ) -> Result<Self, KeyError> {
        let key = series_location.iter().try_fold(
            NaturalKey::new(FOLDER_SERIES_KEY).part(norm(linked_folder_name).as_bytes())?,
            |key, folder| key.part(norm(folder.as_ref()).as_bytes()),
        )?;
        Ok(Self(key.id()))
    }

    pub fn named(format_family: &str, series_name: &str) -> Result<Self, KeyError> {
        let key = NaturalKey::new(NAMED_SERIES_KEY)
            .part(norm(format_family).as_bytes())?
            .part(norm(series_name).as_bytes())?;
        Ok(Self(key.id()))
    }
}

impl BookmarkId {
    #[must_use]
    pub fn of(book: BookId, page: u32) -> Self {
        Self(
            NaturalKey::new(BOOKMARK_KEY)
                .fixed_part(book.as_bytes())
                .fixed_part(&page.to_le_bytes())
                .id(),
        )
    }
}

impl CategoryId {
    pub fn from_name(name: &str) -> Result<Self, KeyError> {
        let key = NaturalKey::new(CATEGORY_KEY).part(norm(name).as_bytes())?;
        Ok(Self(key.id()))
    }

    pub fn minted(name: &str, node: NodeId, hlc: Hlc) -> Result<Self, KeyError> {
        let key = NaturalKey::new(MINTED_CATEGORY_KEY)
            .part(norm(name).as_bytes())?
            .fixed_part(node.as_bytes())
            .fixed_part(&hlc.as_u64().to_le_bytes());
        Ok(Self(key.id()))
    }

    #[must_use]
    pub fn membership_field(&self) -> String {
        membership_field(CATEGORY_MEMBERSHIP_PREFIX, self.as_bytes())
    }

    #[must_use]
    pub fn from_membership_field(field: &str) -> Option<Self> {
        let bytes = membership_target(field, CATEGORY_MEMBERSHIP_PREFIX)?;
        Self::try_from(bytes.as_slice()).ok()
    }
}

fn membership_field(prefix: &str, id: &[u8; 16]) -> String {
    format!("{prefix}{}", uuid::Uuid::from_bytes(*id).simple())
}

fn membership_target(field: &str, prefix: &str) -> Option<[u8; 16]> {
    let hex = field.strip_prefix(prefix)?;
    let is_lowercase_hex = hex
        .bytes()
        .all(|digit| matches!(digit, b'0'..=b'9' | b'a'..=b'f'));
    if hex.len() != ID_HEX_LENGTH || !is_lowercase_hex {
        return None;
    }
    Some(u128::from_str_radix(hex, 16).ok()?.to_be_bytes())
}

impl TagId {
    pub fn from_name(name: &str) -> Result<Self, KeyError> {
        let key = NaturalKey::new(TAG_KEY).part(norm(name).as_bytes())?;
        Ok(Self(key.id()))
    }

    /// For a tag whose name's own id is held by a tag renamed since, so no two tags share an id while each id stays one every device derives the same way.
    pub fn minted(name: &str, node: NodeId, hlc: Hlc) -> Result<Self, KeyError> {
        let key = NaturalKey::new(MINTED_TAG_KEY)
            .part(norm(name).as_bytes())?
            .fixed_part(node.as_bytes())
            .fixed_part(&hlc.as_u64().to_le_bytes());
        Ok(Self(key.id()))
    }

    #[must_use]
    pub fn membership_field(&self) -> String {
        membership_field(TAG_MEMBERSHIP_PREFIX, self.as_bytes())
    }

    #[must_use]
    pub fn from_membership_field(field: &str) -> Option<Self> {
        let bytes = membership_target(field, TAG_MEMBERSHIP_PREFIX)?;
        Self::try_from(bytes.as_slice()).ok()
    }
}

impl ProfileId {
    #[must_use]
    pub fn default_profile() -> Self {
        Self(NaturalKey::new(DEFAULT_PROFILE_KEY).id())
    }

    #[must_use]
    pub fn shared() -> Self {
        Self(NaturalKey::new(SHARED_PROFILE_KEY).id())
    }
}

impl SourceId {
    #[must_use]
    pub fn local() -> Self {
        Self(NaturalKey::new(LOCAL_SOURCE_KEY).id())
    }
}

#[derive(Clone, Copy)]
struct KeyName {
    length_prefix: [u8; 4],
    name: &'static str,
}

impl KeyName {
    const fn new(name: &'static str) -> Self {
        Self {
            length_prefix: compile_time_length_prefix(name.len()),
            name,
        }
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "the assertion keeps the length within u32"
)]
const fn compile_time_length_prefix(length: usize) -> [u8; 4] {
    assert!(length <= u32::MAX as usize);
    (length as u32).to_le_bytes()
}

struct NaturalKey(blake3::Hasher);

impl NaturalKey {
    fn new(key_name: KeyName) -> Self {
        let mut hasher = blake3::Hasher::new_derive_key(ENTITY_ID_CONTEXT);
        hasher.update(&key_name.length_prefix);
        hasher.update(key_name.name.as_bytes());
        Self(hasher)
    }

    fn fixed_part<const LENGTH: usize>(mut self, part: &[u8; LENGTH]) -> Self {
        self.0.update(&const { compile_time_length_prefix(LENGTH) });
        self.0.update(part);
        self
    }

    fn part(mut self, part: &[u8]) -> Result<Self, KeyError> {
        let length =
            u32::try_from(part.len()).map_err(|_| KeyError::PartTooLong { length: part.len() })?;
        self.0.update(&length.to_le_bytes());
        self.0.update(part);
        Ok(self)
    }

    fn id(&self) -> Uuid {
        let mut bytes = [0; 16];
        self.0.finalize_xof().fill(&mut bytes);
        Uuid::new_v8(bytes)
    }
}

fn derived(uuid: Uuid) -> Result<Uuid, IdError> {
    match (uuid.get_version_num(), uuid.get_variant()) {
        (DERIVED_VERSION, Variant::RFC4122) => Ok(uuid),
        (DERIVED_VERSION, _) => Err(IdError::WrongVariant),
        (version, _) => Err(IdError::NotDerived { version }),
    }
}
