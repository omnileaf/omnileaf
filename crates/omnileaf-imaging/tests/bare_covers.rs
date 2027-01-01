#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the images are generated in memory, so a failure should stop the test"
)]

use jpeg_encoder::{ColorType, Encoder};
use omnileaf_imaging::{CoverCut, draw_cover, has_bare_cover_form, is_bare_cover};
use omnileaf_testkit::{PageShape, page_jpeg, page_png};

const START: usize = 2;

fn encoded(width: u16, height: u16, change: impl FnOnce(&mut Encoder<&mut Vec<u8>>)) -> Vec<u8> {
    let rgb: Vec<u8> = (0..usize::from(width) * usize::from(height) * 3)
        .map(|at| u8::try_from(at * 7 % 251).unwrap())
        .collect();
    let mut jpeg = Vec::new();
    let mut encoder = Encoder::new(&mut jpeg, 80);
    change(&mut encoder);
    encoder.encode(&rgb, width, height, ColorType::Rgb).unwrap();
    jpeg
}

fn plain(width: u16, height: u16) -> Vec<u8> {
    encoded(width, height, |_| {})
}

fn with_segment(jpeg: &[u8], marker: u8, body: &[u8]) -> Vec<u8> {
    let length = u16::try_from(body.len() + 2).unwrap().to_be_bytes();
    [
        &jpeg[..START],
        &[0xFF, marker],
        &length,
        body,
        &jpeg[START..],
    ]
    .concat()
}

#[test]
fn takes_every_cover_this_app_draws() {
    for (shape, width) in [(PageShape::Portrait, 1.0), (PageShape::Spread, 0.3)] {
        let page = page_jpeg(7, 0, shape).unwrap();
        let cut = CoverCut {
            left: 0.0,
            top: 0.0,
            width,
        };

        let cover = draw_cover(&page, cut, 1024 * 1024).unwrap();

        assert!(is_bare_cover(&cover.jpeg), "{shape:?}");
    }
    assert!(is_bare_cover(&encoded(200, 300, |encoder| {
        encoder.set_progressive(true);
        encoder.set_restart_interval(4);
    })));
}

#[test]
fn takes_at_most_800_by_1200() {
    assert!(is_bare_cover(&plain(800, 1200)));
    assert!(is_bare_cover(&plain(1, 1)));
    assert!(!is_bare_cover(&plain(801, 1200)));
    assert!(!is_bare_cover(&plain(800, 1201)));
}

#[test]
fn refuses_a_picture_that_carries_anything_else() {
    let cover = plain(20, 30);
    let marked = [
        (0xE0, &b"JFXX\0\x10private"[..]),
        (0xE1, b"Exif\0\0private"),
        (0xE1, b"XMP\0private"),
        (0xE2, b"ICC_PROFILE\0\x01\x01private"),
        (0xED, b"Photoshop 3.0\0private"),
        (0xFE, b"private"),
        (0xE0, b"JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01abc"),
    ];
    assert!(is_bare_cover(&cover));

    for (marker, body) in marked {
        let changed = with_segment(&cover, marker, body);
        assert!(!has_bare_cover_form(&changed), "{marker:x} {body:?}");
    }
    assert!(!has_bare_cover_form(&[&cover[..], b"private"].concat()));
    assert!(!has_bare_cover_form(&[&cover[..], &cover].concat()));
}

#[test]
fn refuses_a_cover_cut_at_any_point() {
    let cover = plain(20, 30);

    for end in 0..cover.len() {
        assert!(!is_bare_cover(&cover[..end]), "{end}");
    }
}

#[test]
fn refuses_what_has_the_form_of_a_cover_and_no_picture() {
    let cover = plain(20, 30);
    let scan = cover
        .windows(2)
        .position(|pair| pair == [0xFF, 0xDA])
        .unwrap();
    let tables = cover
        .windows(2)
        .position(|pair| pair == [0xFF, 0xDB])
        .unwrap();
    let length = usize::from(u16::from_be_bytes([cover[tables + 2], cover[tables + 3]]));
    let without_tables = [&cover[..tables], &cover[tables + 2 + length..]].concat();
    let without_scan = [&cover[..scan], &[0xFF, 0xD9]].concat();

    assert!(has_bare_cover_form(&without_tables));
    assert!(!is_bare_cover(&without_tables));
    assert!(!has_bare_cover_form(&without_scan));
    assert!(!is_bare_cover(
        &page_png(7, 0, PageShape::Portrait).unwrap()
    ));
    assert!(!is_bare_cover(b""));
}
