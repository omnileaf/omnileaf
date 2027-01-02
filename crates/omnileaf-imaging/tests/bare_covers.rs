#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the images are generated in memory, so a failure should stop the test"
)]

use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use omnileaf_imaging::{CoverCut, draw_cover, has_bare_cover_form, is_bare_cover};
use omnileaf_testkit::{PageShape, page_jpeg, page_png, page_webp};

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
    let progressive = encoded(200, 300, |encoder| encoder.set_progressive(true));
    let pages = [
        ("jpeg", page_jpeg(7, 0, PageShape::Portrait).unwrap()),
        ("wide jpeg", page_jpeg(7, 0, PageShape::Spread).unwrap()),
        ("progressive jpeg", progressive),
        ("grey jpeg", of_kind(ColorType::Luma, 1)),
        ("ink jpeg", of_kind(ColorType::Cmyk, 4)),
        ("inverted ink jpeg", of_kind(ColorType::Ycck, 4)),
        ("png", page_png(7, 0, PageShape::Portrait).unwrap()),
        ("webp", page_webp(7, 0, PageShape::Portrait).unwrap()),
    ];
    let cut = CoverCut {
        left: 0.0,
        top: 0.0,
        width: 0.3,
    };
    for (kind, page) in pages {
        let largest = draw_cover(&page, cut, usize::MAX).unwrap().jpeg;
        let mut smaller = Vec::new();
        let mut most_bytes = largest.len();
        while let Ok(cover) = draw_cover(&page, cut, most_bytes - 1) {
            most_bytes = cover.jpeg.len();
            smaller.push(cover.jpeg);
        }

        assert!(is_bare_cover(&largest), "{kind}");
        assert!(smaller.iter().all(|jpeg| is_bare_cover(jpeg)), "{kind}");
    }
}

fn of_kind(kind: ColorType, channels: usize) -> Vec<u8> {
    let pixels = vec![120; 200 * 300 * channels];
    let mut jpeg = Vec::new();
    Encoder::new(&mut jpeg, 90)
        .encode(&pixels, 200, 300, kind)
        .unwrap();
    jpeg
}

fn in_a_scan_for_each_colour(encoder: &mut Encoder<&mut Vec<u8>>) {
    encoder.set_sampling_factor(SamplingFactor::F_1_1);
    encoder.set_optimized_huffman_tables(true);
}

/// The JPEG with the pixels from its scan at this place on coded once more.
fn with_scan_again(jpeg: &[u8], scan: usize) -> Vec<u8> {
    let starts: Vec<usize> = jpeg
        .windows(2)
        .enumerate()
        .filter(|(_, pair)| *pair == [0xFF, 0xDA])
        .map(|(at, _)| at)
        .collect();
    let end = jpeg.len() - 2;
    let next = starts.get(scan + 1).copied().unwrap_or(end);
    [&jpeg[..end], &jpeg[starts[scan]..next], &jpeg[end..]].concat()
}

#[test]
fn takes_each_colour_once_together_or_apart() {
    let (together, apart) = (
        plain(200, 300),
        encoded(200, 300, in_a_scan_for_each_colour),
    );

    for jpeg in [&together, &apart] {
        assert!(is_bare_cover(jpeg));
        assert!(!has_bare_cover_form(&with_scan_again(jpeg, 0)));
    }
    assert!(!has_bare_cover_form(&with_scan_again(&apart, 2)));
}

#[test]
fn refuses_a_picture_coded_in_another_way_than_baseline() {
    let mut extended = plain(20, 30);
    let frame = extended
        .windows(2)
        .position(|pair| pair == [0xFF, 0xC0])
        .unwrap();
    extended[frame + 1] = 0xC1;
    let progressive = encoded(20, 30, |encoder| encoder.set_progressive(true));

    assert!(!has_bare_cover_form(&extended));
    assert!(!has_bare_cover_form(&progressive));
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
