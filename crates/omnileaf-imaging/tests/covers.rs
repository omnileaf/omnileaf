#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the images are generated in memory, so a failure should stop the test"
)]

use omnileaf_imaging::{CoverCut, ImagingError, Size, draw_cover, draw_upright};
use omnileaf_testkit::{PageShape, incompressible_bytes, page_webp, webp_header_only};
use proptest::prelude::*;

const MOST_BYTES: usize = 1024 * 1024;
const PRIVATE: &[u8] = b"private text";
const TOLERANCE: u8 = 12;
const RED: [u8; 3] = [200, 30, 30];
const GREEN: [u8; 3] = [30, 180, 30];
const BLUE: [u8; 3] = [30, 30, 200];
const YELLOW: [u8; 3] = [220, 200, 30];
const WHITE: [u8; 3] = [255; 3];
/// Top left, top right, bottom left, bottom right.
const QUARTERS: [[u8; 3]; 4] = [RED, GREEN, BLUE, YELLOW];
const WHOLE: CoverCut = CoverCut {
    left: 0.0,
    top: 0.0,
    width: 1.0,
};

fn size(width: u32, height: u32) -> Size {
    Size { width, height }
}

fn quarters(shown: Size, (x, y): (u32, u32)) -> [u8; 3] {
    let right = usize::from(x >= shown.width / 2);
    let below = usize::from(y >= shown.height / 2);
    QUARTERS[below * 2 + right]
}

fn exif(orientation: u8) -> Vec<u8> {
    let mut tiff = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
    tiff.extend_from_slice(&[orientation, 0, 0, 0, 0, 0, 0, 0]);
    tiff
}

/// Where a pixel of the stored image is shown once a viewer follows the orientation.
fn shown_place(orientation: u8, shown: Size, (x, y): (u32, u32)) -> (u32, u32) {
    let (right, foot) = (shown.width - 1, shown.height - 1);
    match orientation {
        2 => (right - x, y),
        3 => (right - x, foot - y),
        4 => (x, foot - y),
        5 => (y, x),
        6 => (right - y, x),
        7 => (right - y, foot - x),
        8 => (y, foot - x),
        _ => (x, y),
    }
}

/// The samples of an image shown in four quarters once it is turned.
fn stored_quarters(orientation: u8, shown: Size) -> (Size, Vec<u8>) {
    let stored = if orientation >= 5 {
        size(shown.height, shown.width)
    } else {
        shown
    };
    let rgb = (0..stored.height)
        .flat_map(|y| (0..stored.width).map(move |x| (x, y)))
        .flat_map(|place| quarters(shown, shown_place(orientation, shown, place)))
        .collect();
    (stored, rgb)
}

fn jpeg(orientation: Option<u8>, stored: Size, rgb: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut encoder = jpeg_encoder::Encoder::new(&mut bytes, 95);
    if let Some(orientation) = orientation {
        encoder.add_exif_metadata(&exif(orientation)).unwrap();
    }
    encoder.add_app_segment(13, PRIVATE.to_vec()).unwrap();
    let edge = |length: u32| u16::try_from(length).unwrap();
    encoder
        .encode(
            rgb,
            edge(stored.width),
            edge(stored.height),
            jpeg_encoder::ColorType::Rgb,
        )
        .unwrap();
    bytes
}

fn png(
    stored: Size,
    colour: png::ColorType,
    samples: &[u8],
    change: impl FnOnce(&mut png::Info<'static>),
) -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut info = png::Info::with_size(stored.width, stored.height);
    info.color_type = colour;
    change(&mut info);
    let mut writer = png::Encoder::with_info(&mut bytes, info)
        .unwrap()
        .write_header()
        .unwrap();
    writer.write_image_data(samples).unwrap();
    writer.finish().unwrap();
    bytes
}

fn decoded(jpeg: &[u8]) -> (Size, Vec<u8>) {
    let mut decoder = jpeg_decoder::Decoder::new(jpeg);
    let pixels = decoder.decode().unwrap();
    let info = decoder.info().unwrap();
    (size(info.width.into(), info.height.into()), pixels)
}

/// The colour in the middle of each quarter.
fn middles(jpeg: &[u8]) -> [[u8; 3]; 4] {
    let (size, rgb) = decoded(jpeg);
    [(1, 1), (3, 1), (1, 3), (3, 3)].map(|(across, down)| {
        let (x, y) = (size.width * across / 4, size.height * down / 4);
        let at = usize::try_from((y * size.width + x) * 3).unwrap();
        rgb[at..at + 3].try_into().unwrap()
    })
}

fn are_close(found: [[u8; 3]; 4], expected: [[u8; 3]; 4]) -> bool {
    found
        .as_flattened()
        .iter()
        .zip(expected.as_flattened())
        .all(|(left, right)| left.abs_diff(*right) <= TOLERANCE)
}

#[test]
fn shows_the_part_cut_in_the_shape_of_a_cover() {
    let shown = size(600, 900);
    let (stored, rgb) = stored_quarters(1, shown);
    let page = jpeg(None, stored, &rgb);
    let cut = |left: f64, top: f64, width: f64| CoverCut { left, top, width };

    let covers = [
        cut(0.0, 0.0, 1.0),
        cut(0.5, 0.0, 0.5),
        cut(0.0, 0.5, 0.5),
        cut(0.25, 0.25, 0.5),
    ]
    .map(|cut| draw_cover(&page, cut, MOST_BYTES).unwrap());

    let sizes = covers.each_ref().map(|cover| cover.size);
    assert_eq!(
        sizes,
        [shown, size(300, 450), size(300, 450), size(300, 450)]
    );
    let expected = [QUARTERS, [GREEN; 4], [BLUE; 4], QUARTERS];
    for (cover, expected) in covers.iter().zip(expected) {
        let found = middles(&cover.jpeg);
        assert!(are_close(found, expected), "{found:?} is not {expected:?}");
        assert_eq!(decoded(&cover.jpeg).0, cover.size);
    }
}

#[test]
fn turns_a_picture_as_it_is_shown_before_it_is_cut() {
    let shown = size(480, 720);
    let lower_right = CoverCut {
        left: 0.5,
        top: 0.5,
        width: 0.5,
    };
    for orientation in 1..=8 {
        let (stored, rgb) = stored_quarters(orientation, shown);
        let turned_png = png(stored, png::ColorType::Rgb, &rgb, |info| {
            info.exif_metadata = Some(exif(orientation).into());
        });
        for picture in [jpeg(Some(orientation), stored, &rgb), turned_png] {
            let whole = draw_cover(&picture, WHOLE, MOST_BYTES).unwrap();
            let part = draw_cover(&picture, lower_right, MOST_BYTES).unwrap();
            let upright = draw_upright(&picture).unwrap().drawn;

            assert_eq!([whole.size, upright.size], [shown; 2], "{orientation}");
            assert!(are_close(middles(&whole.jpeg), QUARTERS), "{orientation}");
            assert!(are_close(middles(&upright.jpeg), QUARTERS), "{orientation}");
            assert!(are_close(middles(&part.jpeg), [YELLOW; 4]), "{orientation}");
        }
    }
}

#[test]
fn keeps_nothing_of_a_file_but_its_pixels() {
    let (stored, rgb) = stored_quarters(6, size(60, 90));
    let picture = jpeg(Some(6), stored, &rgb);
    assert!(picture.windows(4).any(|bytes| bytes == b"Exif"));

    for drawn in [
        draw_cover(&picture, WHOLE, MOST_BYTES).unwrap(),
        draw_upright(&picture).unwrap().drawn,
    ] {
        let carries = |text: &[u8]| drawn.jpeg.windows(text.len()).any(|bytes| bytes == text);
        assert!(!carries(b"Exif") && !carries(PRIVATE));
    }
}

#[test]
fn is_at_most_800_by_1200_and_never_larger_than_what_it_shows() {
    let drawn = |width: u32, height: u32, cut: CoverCut| {
        let samples = vec![128; usize::try_from(width * height).unwrap()];
        let page = png(
            size(width, height),
            png::ColorType::Grayscale,
            &samples,
            |_| {},
        );
        draw_cover(&page, cut, MOST_BYTES).unwrap().size
    };
    let third = CoverCut {
        width: 1.0 / 3.0,
        ..WHOLE
    };

    assert_eq!(drawn(2000, 3000, WHOLE), size(800, 1200));
    assert_eq!(drawn(900, 9000, WHOLE), size(800, 1200));
    assert_eq!(drawn(801, 1202, WHOLE), size(800, 1200));
    assert_eq!(drawn(300, 450, WHOLE), size(300, 450));
    assert_eq!(drawn(2000, 1000, third), size(667, 1001));
    assert_eq!(drawn(1, 2, WHOLE), size(1, 2));
}

#[test]
fn shows_see_through_pixels_on_white_and_the_first_frame_of_a_moving_picture() {
    let see_through = png(
        size(20, 30),
        png::ColorType::Rgba,
        &[0; 20 * 30 * 4],
        |_| {},
    );
    let mut moving = Vec::new();
    let mut encoder = png::Encoder::new(&mut moving, 20, 30);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_animated(2, 0).unwrap();
    let mut writer = encoder.write_header().unwrap();
    for frame in [GREEN, BLUE] {
        writer.write_image_data(&frame.repeat(20 * 30)).unwrap();
    }
    writer.finish().unwrap();

    for (picture, expected) in [(see_through, WHITE), (moving, GREEN)] {
        let cover = draw_cover(&picture, WHOLE, MOST_BYTES).unwrap();
        let found = middles(&cover.jpeg);
        assert!(are_close(found, [expected; 4]), "{found:?}");
    }
}

#[test]
fn lowers_its_quality_until_it_fits_and_refuses_what_never_does() {
    let shown = size(800, 1200);
    let noise = incompressible_bytes(7, 800 * 1200 * 3);
    let page = png(shown, png::ColorType::Rgb, &noise, |_| {});

    let roomy = draw_cover(&page, WHOLE, usize::MAX).unwrap();
    let most_bytes = roomy.jpeg.len() * 3 / 4;
    let tight = draw_cover(&page, WHOLE, most_bytes).unwrap();

    assert!(tight.jpeg.len() <= most_bytes);
    assert_eq!(tight.size, shown);
    assert!(matches!(
        draw_cover(&page, WHOLE, 1000),
        Err(ImagingError::CoverTooLarge { .. })
    ));
    assert!(draw_cover(&page, WHOLE, MOST_BYTES).is_ok());
}

#[test]
fn refuses_a_part_outside_the_picture() {
    let page = png(size(30, 30), png::ColorType::Grayscale, &[0; 900], |_| {});
    let refused = [
        WHOLE,
        CoverCut {
            width: 0.0,
            ..WHOLE
        },
        CoverCut {
            left: -0.2,
            top: 0.0,
            width: 0.5,
        },
        CoverCut {
            left: 0.8,
            top: 0.0,
            width: 0.5,
        },
        CoverCut {
            left: 0.0,
            top: 0.6,
            width: 0.5,
        },
        CoverCut {
            left: f64::NAN,
            top: 0.0,
            width: 0.5,
        },
    ];

    for cut in refused {
        let drawn = draw_cover(&page, cut, MOST_BYTES);
        assert!(matches!(drawn, Err(ImagingError::CoverOutside)), "{cut:?}");
    }
}

#[test]
fn refuses_what_it_cannot_open_and_what_takes_too_much_memory() {
    let unreadable =
        |drawn: Result<_, ImagingError>| matches!(drawn, Err(ImagingError::Unsupported));
    for picture in [&b""[..], b"GIF89a", b"\0\0\0\x18ftypheic", b"not a picture"] {
        assert!(unreadable(draw_upright(picture).map(drop)));
        assert!(unreadable(draw_cover(picture, WHOLE, MOST_BYTES).map(drop)));
    }
    let huge = webp_header_only(16_000, 16_000);
    assert!(matches!(
        draw_upright(&huge),
        Err(ImagingError::TooLarge { .. })
    ));
}

#[test]
fn draws_a_webp_page_and_shrinks_one_shown_whole_to_place_a_cover_on() {
    let page = page_webp(3, 1, PageShape::Portrait).unwrap();
    let wide = png(
        size(4000, 2000),
        png::ColorType::Grayscale,
        &vec![90; 4000 * 2000],
        |_| {},
    );

    assert!(draw_upright(&page).is_ok());
    let upright = draw_upright(&wide).unwrap();
    assert_eq!(upright.drawn.size, size(2828, 1414));
    assert_eq!(upright.whole, size(4000, 2000));
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn draws_any_part_that_fits_on_any_small_picture(
        width in 1_u32..60,
        height in 1_u32..60,
        orientation in 1_u8..=8,
        part in 0.01_f64..=1.0,
        across in 0.0_f64..=1.0,
        down in 0.0_f64..=1.0,
    ) {
        let (stored, rgb) = stored_quarters(orientation, size(width, height));
        let picture = jpeg(Some(orientation), stored, &rgb);
        let widest = (f64::from(height) / 1.5 / f64::from(width)).min(1.0);
        let cut_width = widest * part;
        let cut_height = cut_width * f64::from(width) * 1.5 / f64::from(height);
        let cut = CoverCut {
            left: (1.0 - cut_width) * across,
            top: (1.0 - cut_height) * down,
            width: cut_width,
        };

        let cover = draw_cover(&picture, cut, MOST_BYTES).unwrap();

        prop_assert!(f64::from(cover.size.width) <= (cut_width * f64::from(width)).max(1.0) + 0.5);
        prop_assert_eq!(decoded(&cover.jpeg).0, cover.size);
    }
}
