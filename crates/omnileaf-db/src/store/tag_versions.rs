use omnileaf_sync_proto::{ProfileId, SeriesId, TagId};
use rusqlite::Connection;

use crate::Error;

use super::{Key, LabelKey, SeriesEditKey, local::current_profile, register};

pub(crate) fn metadata_tag_version(
    connection: &Connection,
    series: SeriesId,
    names: &[String],
) -> Result<String, Error> {
    let mut version = blake3::Hasher::new_derive_key("omnileaf.app shared tags snapshot v1");
    version.update(series.as_bytes());
    let address = Key::from(SeriesEditKey::Tags(series)).address(ProfileId::shared());
    let edited = register::read(connection, &address)?;
    version.update(&[u8::from(edited.is_some())]);
    if let Some(edited) = edited {
        version.update(edited.fingerprint().as_bytes());
    }
    for name in names {
        version.update(&name.len().to_le_bytes());
        version.update(name.as_bytes());
    }
    Ok(version.finalize().to_hex().to_string())
}

pub(crate) fn personal_tag_version(
    connection: &Connection,
    series: SeriesId,
    (tag, name): (TagId, &str),
) -> Result<Option<String>, Error> {
    let profile = current_profile(connection)?;
    let address = Key::from(LabelKey::SeriesTag { series, tag }).address(profile);
    let Some(membership) = register::read(connection, &address)? else {
        return Ok(None);
    };
    let mut version = blake3::Hasher::new_derive_key("omnileaf.app personal tag snapshot v1");
    version.update(profile.as_bytes());
    version.update(series.as_bytes());
    version.update(tag.as_bytes());
    version.update(membership.fingerprint().as_bytes());
    version.update(name.as_bytes());
    Ok(Some(version.finalize().to_hex().to_string()))
}
