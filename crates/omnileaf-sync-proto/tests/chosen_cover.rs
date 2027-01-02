#![expect(
    clippy::unwrap_used,
    reason = "each sample is built from constants, so one that does not build should stop the test"
)]

use omnileaf_sync_proto::{
    BookId, COVER_PARTS, ChosenCover, CoverPlacement, CoverPlacementError, Fingerprint, ImageEntry,
    PictureName, PictureNameError, Value,
};
use proptest::prelude::*;

fn book() -> BookId {
    BookId::local(&Fingerprint::pmf1([ImageEntry { crc32: 1, size: 1 }]).unwrap())
}

fn page_cover() -> ChosenCover {
    ChosenCover::Page {
        book: book(),
        index: 300,
        placement: CoverPlacement::new(0, 23, 500_000).unwrap(),
        picture: PictureName::of(b"sample"),
    }
}

#[test]
fn writes_a_page_as_its_kind_book_index_placement_and_picture() {
    let cover = page_cover();

    let written = Value::from(cover).to_cbor();

    let expected = [
        &[0x85, 0x00, 0x50][..],
        book().as_bytes(),
        &[
            0x19, 0x01, 0x2c, 0x83, 0x00, 0x17, 0x1a, 0x00, 0x07, 0xa1, 0x20, 0x50,
        ],
        PictureName::of(b"sample").as_bytes(),
    ]
    .concat();
    assert_eq!(written, expected);
}

#[test]
fn writes_a_picked_picture_as_its_kind_and_name() {
    let name = PictureName::of(b"sample");

    let written = Value::from(ChosenCover::Picture(name)).to_cbor();

    assert_eq!(written, [&[0x82, 0x01, 0x50][..], name.as_bytes()].concat());
}

#[test]
fn names_a_picture_by_the_first_16_bytes_of_its_blake3_hash() {
    let hash = blake3::hash(b"sample").to_hex();

    let name = PictureName::of(b"sample").to_string();

    assert_eq!(name, hash[..32]);
}

#[test]
fn reads_a_picture_name_only_from_its_own_lowercase_hex() {
    let name = PictureName::of(b"sample");
    let hex = name.to_string();
    let refused = [
        hex.to_uppercase(),
        hex[1..].to_owned(),
        format!("{}é", &hex[2..]),
        format!("{}+1", &hex[2..]),
    ]
    .map(|text| text.parse::<PictureName>());

    assert_eq!(hex.parse(), Ok(name));
    assert_eq!(refused, [const { Err(PictureNameError::NotHex) }; 4]);
    assert_eq!(
        hex[2..].parse::<PictureName>(),
        Err(PictureNameError::WrongLength { length: 15 })
    );
}

#[test]
fn places_a_cover_only_on_its_page() {
    let most = COVER_PARTS;

    let placed = [
        (0, 0, most),
        (0, 0, 0),
        (1, 0, most),
        (0, most, most),
        (most - 1, most - 1, 1),
        (u32::MAX, 0, 1),
    ]
    .map(|(left, top, width)| CoverPlacement::new(left, top, width).is_ok());

    assert_eq!(placed, [true, false, false, false, true, false]);
    assert_eq!(CoverPlacement::new(0, 0, 0), Err(CoverPlacementError));
}

#[test]
fn leaves_a_kind_of_cover_it_does_not_know_or_cannot_use_unread() {
    let name = || Value::Bytes(PictureName::of(b"sample").as_bytes().to_vec());
    let whole = || {
        Value::List(vec![
            Value::Unsigned(0),
            Value::Unsigned(0),
            Value::Unsigned(1),
        ])
    };
    let page = |book: Value, index: u64, placement: Value| {
        Value::List(vec![
            Value::Unsigned(0),
            book,
            Value::Unsigned(index),
            placement,
            name(),
        ])
    };
    let id = || Value::Bytes(book().as_bytes().to_vec());
    let values = [
        Value::Null,
        Value::Text("cover".to_owned()),
        Value::List(Vec::new()),
        Value::List(vec![Value::Unsigned(2), name()]),
        Value::List(vec![Value::Unsigned(1)]),
        Value::List(vec![Value::Unsigned(1), Value::Bytes(vec![1; 15])]),
        page(Value::Bytes(vec![0; 16]), 0, whole()),
        page(id(), u64::from(u32::MAX) + 1, whole()),
        page(id(), 0, Value::List(vec![Value::Unsigned(0); 3])),
        page(id(), 0, Value::List(vec![Value::Unsigned(0); 2])),
    ];

    let read = values.map(|value| ChosenCover::read(&value));

    assert_eq!(read, [None; 10]);
    assert!(ChosenCover::read(&page(id(), 0, whole())).is_some());
}

#[test]
fn reads_a_cover_by_its_first_items_whatever_a_later_version_wrote_after_them() {
    let later = || {
        [
            Value::Bytes(vec![7; 32]),
            Value::List(vec![Value::Null]),
            Value::Unsigned(1),
        ]
    };

    for cover in [
        page_cover(),
        ChosenCover::Picture(PictureName::of(b"sample")),
    ] {
        let Value::List(mut items) = Value::from(cover) else {
            panic!("a cover is a list");
        };
        for item in later() {
            items.push(item);
            assert_eq!(ChosenCover::read(&Value::List(items.clone())), Some(cover));
        }
    }
}

proptest! {
    #[test]
    fn reads_back_every_cover_it_writes(
        index in any::<u32>(),
        (left, width) in (0..COVER_PARTS).prop_flat_map(|left| (Just(left), 1..=COVER_PARTS - left)),
        top in 0..COVER_PARTS,
        jpeg in any::<Vec<u8>>(),
    ) {
        let picture = PictureName::of(&jpeg);
        let covers = [
            ChosenCover::Picture(picture),
            ChosenCover::Page {
                book: book(),
                index,
                placement: CoverPlacement::new(left, top, width).unwrap(),
                picture,
            },
        ];

        for cover in covers {
            let value = Value::from_cbor(&Value::from(cover).to_cbor()).unwrap();

            prop_assert_eq!(ChosenCover::read(&value), Some(cover));
            prop_assert_eq!(cover.picture(), picture);
        }
    }
}
