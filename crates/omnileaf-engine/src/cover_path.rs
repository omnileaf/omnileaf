use std::{fmt, str::FromStr};

use omnileaf_db::catalog::{Cover, SeriesCover};
use serde::Serialize;
use specta::{Type, Types, datatype::DataType};

use crate::ipc_brand::branded_string;

const THUMBNAIL_ROUTE: &str = "thumb";
pub(crate) const THUMBNAIL_VERSION: &str = "v1";
const CHOSEN: &str = "chosen";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(into = "String")]
pub struct CoverPath(pub(crate) SeriesCover);

#[derive(Debug, thiserror::Error)]
#[error("read {text:?} as a cover path, which isn't one the library gave out")]
pub struct MalformedCoverPath {
    text: String,
}

impl From<Cover> for CoverPath {
    fn from(cover: Cover) -> Self {
        Self(SeriesCover::Of(cover))
    }
}

/// The path of an omni request as a log may tell it, which names no picture a person chose or picked.
#[must_use]
pub fn path_for_logs(path: &str) -> &str {
    const BEFORE_A_PRIVATE_NAME: [&str; 2] = ["/thumb/v1/chosen", "/picked"];
    BEFORE_A_PRIVATE_NAME
        .into_iter()
        .find(|start| path.starts_with(start))
        .unwrap_or(path)
}

impl fmt::Display for CoverPath {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{THUMBNAIL_ROUTE}/{THUMBNAIL_VERSION}/")?;
        match self.0 {
            SeriesCover::Chosen(picture) => write!(formatter, "{CHOSEN}/{picture}"),
            SeriesCover::Of(Cover { book, file, rev }) => write!(formatter, "{book}/{file}/{rev}"),
        }
    }
}

impl FromStr for CoverPath {
    type Err = MalformedCoverPath;

    fn from_str(text: &str) -> Result<Self, MalformedCoverPath> {
        let malformed = || MalformedCoverPath {
            text: text.to_owned(),
        };
        Ok(Self(match text.split('/').collect::<Vec<_>>()[..] {
            [THUMBNAIL_ROUTE, THUMBNAIL_VERSION, CHOSEN, picture] => {
                SeriesCover::Chosen(picture.parse().map_err(|_| malformed())?)
            }
            [THUMBNAIL_ROUTE, THUMBNAIL_VERSION, book, file, rev] => SeriesCover::Of(Cover {
                book: book.parse().map_err(|_| malformed())?,
                file: file.parse().map_err(|_| malformed())?,
                rev: rev.parse().map_err(|_| malformed())?,
            }),
            _ => return Err(malformed()),
        }))
    }
}

impl From<CoverPath> for String {
    fn from(path: CoverPath) -> Self {
        path.to_string()
    }
}

impl Type for CoverPath {
    fn definition(types: &mut Types) -> DataType {
        branded_string("CoverPath", types)
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::PictureName;
    use proptest::prelude::*;

    use super::*;
    use crate::library_book::sample_book_id;

    fn cover(crc32: u32, file: i64, rev: u32) -> CoverPath {
        cover_of(crc32, file, rev).into()
    }

    fn cover_of(crc32: u32, file: i64, rev: u32) -> Cover {
        Cover {
            book: sample_book_id(crc32).0,
            file: file.to_string().parse().unwrap(),
            rev,
        }
    }

    fn chosen(jpeg: &[u8]) -> CoverPath {
        CoverPath(SeriesCover::Chosen(PictureName::of(jpeg)))
    }

    #[test]
    fn names_the_route_the_version_and_the_ids() {
        let text = cover(1, 7, 2).to_string();

        assert_eq!(text, format!("thumb/v1/{}/7/2", sample_book_id(1).0));
    }

    #[test]
    fn names_a_chosen_picture_by_its_hex_alone() {
        let text = chosen(b"a cover").to_string();

        assert_eq!(
            text,
            format!("thumb/v1/chosen/{}", PictureName::of(b"a cover"))
        );
    }

    #[test]
    fn tells_a_log_no_more_of_a_chosen_or_picked_picture_than_that_it_is_one() {
        let path = format!("/{}", chosen(b"a cover"));
        let longer = format!("{path}/more");

        let told = [
            path.as_str(),
            &longer,
            "/thumb/v1/chosen",
            "/thumb/v1/chosen/",
        ]
        .map(path_for_logs);

        assert_eq!(told, ["/thumb/v1/chosen"; 4]);
        assert_eq!(path_for_logs("/picked/v1/0a1b"), "/picked");
        assert_eq!(
            path_for_logs("/thumb/v1/a-book/7/2"),
            "/thumb/v1/a-book/7/2"
        );
    }

    proptest! {
        #[test]
        fn reads_back_the_path_it_wrote(crc32 in any::<u32>(), file in any::<i64>(), rev in any::<u32>()) {
            let path = cover(crc32, file, rev);

            let read = path.to_string().parse::<CoverPath>();

            prop_assert_eq!(read.ok(), Some(path));
        }

        #[test]
        fn reads_back_the_path_of_a_chosen_picture(jpeg in any::<Vec<u8>>()) {
            let path = chosen(&jpeg);

            let read = path.to_string().parse::<CoverPath>();

            prop_assert_eq!(read.ok(), Some(path));
        }
    }

    #[test]
    fn refuses_a_path_the_library_never_gave_out() {
        let book = sample_book_id(1).0;
        let picture = PictureName::of(b"a cover").to_string();
        let refused = [
            String::new(),
            "thumb".to_owned(),
            format!("thumb/v2/{book}/7/2"),
            format!("page/v1/{book}/7/2"),
            format!("thumb/v1/{book}/7"),
            format!("thumb/v1/{book}/7/2/3"),
            format!("thumb/v1/{book}/seven/2"),
            format!("thumb/v1/{book}/7/-2"),
            "thumb/v1/not-a-book/7/2".to_owned(),
            format!("thumb/v1/{book}/../2"),
            "thumb/v1/chosen".to_owned(),
            "thumb/v1/chosen/".to_owned(),
            format!("thumb/v2/chosen/{picture}"),
            format!("thumb/v1/chosen/{picture}/"),
            format!("thumb/v1/chosen/{picture}/2"),
            format!("thumb/v1/chosen/{}", picture.to_uppercase()),
            format!("thumb/v1/chosen/{}", &picture[1..]),
            format!("thumb/v1/chosen/{picture}00"),
            "thumb/v1/chosen/../../library.sqlite".to_owned(),
        ];

        let read: Vec<_> = refused
            .iter()
            .map(|text| text.parse::<CoverPath>())
            .collect();

        assert!(read.iter().all(Result::is_err), "{read:?}");
    }
}
