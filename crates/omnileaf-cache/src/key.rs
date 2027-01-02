use std::{fmt, str::FromStr};

use crate::CacheError;

/// Names an entry of a disk cache, which logs tell in full unless it starts with `CacheKey::PRIVATE`.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct CacheKey(String);

impl CacheKey {
    pub const MAX_LENGTH: usize = 128;
    pub const PRIVATE: &str = "private-";

    pub(crate) fn as_file_name(&self) -> &str {
        &self.0
    }
}

impl FromStr for CacheKey {
    type Err = CacheError;

    fn from_str(text: &str) -> Result<Self, CacheError> {
        let is_plain = (1..=Self::MAX_LENGTH).contains(&text.len())
            && text
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
        if is_plain {
            Ok(Self(text.to_owned()))
        } else {
            Err(CacheError::MalformedKey {
                text: text.to_owned(),
            })
        }
    }
}

impl fmt::Display for CacheKey {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let told = if self.0.starts_with(Self::PRIVATE) {
            Self::PRIVATE
        } else {
            &self.0
        };
        formatter.write_str(told)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_private_key_by_no_more_than_its_start() {
        let shown = ["private-cover-a1b2", "page-v2-3"]
            .map(|text| text.parse::<CacheKey>().unwrap())
            .map(|key| (key.to_string(), key.as_file_name().to_owned()));

        assert_eq!(
            shown,
            [
                ("private-".to_owned(), "private-cover-a1b2".to_owned()),
                ("page-v2-3".to_owned(), "page-v2-3".to_owned()),
            ]
        );
    }
}
