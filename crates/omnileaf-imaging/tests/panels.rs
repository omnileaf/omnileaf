#![expect(
    clippy::unwrap_used,
    clippy::panic,
    reason = "synthetic fixtures must encode and decode successfully"
)]

use omnileaf_imaging::{ImagingError, PanelDirection, PanelLayout, PanelRect, Size, detect_panels};
use omnileaf_testkit::DrawnScan;
use png::{BitDepth, ColorType, Encoder, chunk};

const PAGE: Size = Size {
    width: 240,
    height: 200,
};

const fn rect(x: u32, y: u32, width: u32, height: u32) -> PanelRect {
    PanelRect {
        x,
        y,
        width,
        height,
    }
}

fn scan(size: Size, panels: &[PanelRect], paper: impl Fn(u32, u32) -> u8) -> Vec<u8> {
    let pixels: Vec<_> = (0..size.height)
        .flat_map(|y| {
            let paper = &paper;
            (0..size.width).map(move |x| {
                if panels.iter().any(|panel| contains(*panel, x, y)) {
                    45
                } else {
                    paper(x, y)
                }
            })
        })
        .collect();
    let mut page = Vec::new();
    let mut encoder = Encoder::new(&mut page, size.width, size.height);
    encoder.set_color(ColorType::Grayscale);
    encoder.set_depth(BitDepth::Eight);
    encoder
        .write_header()
        .unwrap()
        .write_image_data(&pixels)
        .unwrap();
    page
}

fn contains(panel: PanelRect, x: u32, y: u32) -> bool {
    (panel.x..panel.x + panel.width).contains(&x) && (panel.y..panel.y + panel.height).contains(&y)
}

fn white(_: u32, _: u32) -> u8 {
    255
}

fn assert_order(page: &[u8], ltr: &[PanelRect], rtl: &[PanelRect]) {
    let layout = detect_panels(page).unwrap();
    let PanelLayout::Panels(rows) = layout else {
        panic!("expected panels, got {layout:?}");
    };
    assert_eq!(rows.ordered(PanelDirection::LeftToRight), ltr);
    assert_eq!(rows.ordered(PanelDirection::RightToLeft), rtl);
}

#[test]
fn separates_clear_horizontal_gutters_from_outer_margins() {
    let panels = [rect(12, 10, 216, 70), rect(18, 95, 204, 95)];
    assert_order(&scan(PAGE, &panels, white), &panels, &panels);
}

#[test]
fn reads_a_grid_top_to_bottom_in_either_direction() {
    let [top_left, top_right, bottom_left, bottom_right] = [
        rect(0, 0, 113, 94),
        rect(127, 0, 113, 94),
        rect(0, 106, 113, 94),
        rect(127, 106, 113, 94),
    ];
    assert_order(
        &scan(
            PAGE,
            &[top_left, top_right, bottom_left, bottom_right],
            white,
        ),
        &[top_left, top_right, bottom_left, bottom_right],
        &[top_right, top_left, bottom_right, bottom_left],
    );
}

#[test]
fn reads_uneven_rows_with_independent_vertical_gutters() {
    let [top_left, top_right, middle, bottom_left, bottom_right] = [
        rect(12, 10, 72, 50),
        rect(100, 10, 128, 50),
        rect(12, 72, 216, 36),
        rect(12, 120, 128, 70),
        rect(154, 120, 74, 70),
    ];
    assert_order(
        &scan(
            PAGE,
            &[top_left, top_right, middle, bottom_left, bottom_right],
            white,
        ),
        &[top_left, top_right, middle, bottom_left, bottom_right],
        &[top_right, top_left, middle, bottom_right, bottom_left],
    );
}

#[test]
fn keeps_a_blank_page_or_single_illustration_whole() {
    for panels in [&[][..], &[rect(0, 0, 240, 200)], &[rect(10, 10, 220, 180)]] {
        assert_eq!(
            detect_panels(&scan(PAGE, panels, white)).unwrap(),
            PanelLayout::WholePage(PAGE)
        );
    }
}

#[test]
fn tolerates_paper_grain_and_sparse_gutter_specks() {
    let panels = [rect(12, 10, 216, 70), rect(12, 95, 216, 95)];
    let paper = |x, y| {
        if (x * 47 + y * 71) % 757 == 0 {
            100
        } else {
            228 + u8::try_from((x * 27 + y * 59) % 25).unwrap()
        }
    };
    assert_order(&scan(PAGE, &panels, paper), &panels, &panels);
}

#[test]
fn keeps_sparse_art_and_pages_with_ambiguous_fragments_whole() {
    for panels in [
        vec![rect(30, 20, 7, 7), rect(90, 150, 8, 8)],
        vec![rect(12, 10, 216, 100), rect(30, 150, 7, 7)],
        vec![rect(12, 10, 80, 150), rect(120, 75, 108, 115)],
    ] {
        assert_eq!(
            detect_panels(&scan(PAGE, &panels, white)).unwrap(),
            PanelLayout::WholePage(PAGE)
        );
    }
}

#[test]
fn accepts_twenty_four_candidates_and_rejects_twenty_five() {
    let mut rows: Vec<_> = (0..5)
        .map(|y| {
            (0..5)
                .map(move |x| rect(8 + 46 * x, 7 + 38 * y, 38, 30))
                .collect::<Vec<_>>()
        })
        .collect();
    let all_panels: Vec<_> = rows.iter().flatten().copied().collect();
    assert_eq!(
        detect_panels(&scan(PAGE, &all_panels, white)).unwrap(),
        PanelLayout::WholePage(PAGE)
    );

    rows.last_mut().unwrap().pop();
    let ltr: Vec<_> = rows.iter().flatten().copied().collect();
    let rtl: Vec<_> = rows
        .iter()
        .flat_map(|row| row.iter().rev().copied())
        .collect();
    assert_order(&scan(PAGE, &ltr, white), &ltr, &rtl);
}

#[test]
fn reports_invalid_encoded_input_without_panicking() {
    assert!(matches!(
        detect_panels(b"unreadable"),
        Err(ImagingError::Unsupported)
    ));
    assert!(detect_panels(b"\x89PNG\r\n\x1a\n").is_err());
}

#[test]
fn maps_downsampled_edges_back_to_original_pixels() {
    let size = Size {
        width: 1024,
        height: 768,
    };
    let [a, b] = [rect(32, 24, 456, 720), rect(536, 24, 456, 720)];
    assert_order(&scan(size, &[a, b], white), &[a, b], &[b, a]);
}

#[test]
fn refuses_a_png_above_the_existing_decode_budget() {
    let mut page = Vec::new();
    let mut encoder = Encoder::new(&mut page, 14_000, 14_000);
    encoder.set_color(ColorType::Rgba);
    encoder.set_depth(BitDepth::Eight);
    let mut writer = encoder.write_header().unwrap();
    writer.write_chunk(chunk::IDAT, &[0x78, 0x9c]).unwrap();
    drop(writer);

    assert!(matches!(
        detect_panels(&page),
        Err(ImagingError::TooLarge { .. })
    ));
}

#[test]
fn maps_scaled_jpeg_decodes_back_to_original_pixels() {
    let scan = DrawnScan {
        width: 2048,
        height: 1536,
        seed: 19,
        grain: 12,
    };
    let [a, b] = [rect(32, 24, 960, 1488), rect(1056, 24, 960, 1488)];
    let page = scan
        .to_jpeg(|x, y| {
            if contains(a, x, y) || contains(b, x, y) {
                [45; 3]
            } else {
                [255; 3]
            }
        })
        .unwrap();
    assert_order(&page, &[a, b], &[b, a]);
}

#[test]
fn a_rotated_exif_page_stays_whole_even_when_its_dimensions_match() {
    let panels = [rect(16, 16, 200, 64), rect(32, 96, 176, 88)];
    let jpeg = omnileaf_testkit::DrawnScan {
        width: 240,
        height: 200,
        seed: 19,
        grain: 0,
    }
    .to_jpeg(|x, y| {
        [if panels.iter().any(|panel| contains(*panel, x, y)) {
            40
        } else {
            255
        }; 3]
    })
    .unwrap();
    let (soi, rest) = jpeg.split_at(2);
    for orientation in [1, 3, 6] {
        let mut tagged = soi.to_vec();
        tagged.extend_from_slice(&[
            0xff,
            0xe1,
            0,
            34,
            b'E',
            b'x',
            b'i',
            b'f',
            0,
            0,
            b'I',
            b'I',
            42,
            0,
            8,
            0,
            0,
            0,
            1,
            0,
            0x12,
            0x01,
            3,
            0,
            1,
            0,
            0,
            0,
            orientation,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
        ]);
        tagged.extend_from_slice(rest);
        if orientation == 1 {
            assert_order(&tagged, &panels, &panels);
        } else {
            assert_eq!(
                detect_panels(&tagged).unwrap(),
                PanelLayout::WholePage(PAGE)
            );
        }
    }
}

fn animated_pixels() -> Vec<u8> {
    let panels = [rect(12, 10, 100, 170), rect(130, 10, 98, 170)];
    (0..PAGE.height)
        .flat_map(|y| {
            (0..PAGE.width).map(move |x| {
                if panels.iter().any(|panel| contains(*panel, x, y)) {
                    40
                } else {
                    255
                }
            })
        })
        .collect()
}

#[test]
fn an_animated_png_stays_whole() {
    let mut bytes = Vec::new();
    let mut encoder = Encoder::new(&mut bytes, PAGE.width, PAGE.height);
    encoder.set_animated(2, 0).unwrap();
    let mut writer = encoder.write_header().unwrap();
    writer.write_image_data(&animated_pixels()).unwrap();
    writer
        .write_image_data(&vec![255; usize::try_from(PAGE.pixels()).unwrap()])
        .unwrap();
    writer.finish().unwrap();
    assert_eq!(detect_panels(&bytes).unwrap(), PanelLayout::WholePage(PAGE));
}

fn webp_chunk(kind: [u8; 4], data: &[u8]) -> Vec<u8> {
    let mut result = kind.to_vec();
    result.extend(u32::try_from(data.len()).unwrap().to_le_bytes());
    result.extend(data);
    if !data.len().is_multiple_of(2) {
        result.push(0);
    }
    result
}

#[test]
fn an_animated_webp_stays_whole() {
    let rgb: Vec<_> = animated_pixels()
        .into_iter()
        .flat_map(|level| [level; 3])
        .collect();
    let mut still = Vec::new();
    image_webp::WebPEncoder::new(&mut still)
        .encode(&rgb, PAGE.width, PAGE.height, image_webp::ColorType::Rgb8)
        .unwrap();
    let mut riff = b"WEBP".to_vec();
    riff.extend(webp_chunk(*b"VP8X", &[2, 0, 0, 0, 239, 0, 0, 199, 0, 0]));
    riff.extend(webp_chunk(*b"ANIM", &[0; 6]));
    let mut frame = vec![0, 0, 0, 0, 0, 0, 239, 0, 0, 199, 0, 0, 100, 0, 0, 0];
    frame.extend(still.get(12..).unwrap());
    riff.extend(webp_chunk(*b"ANMF", &frame));
    riff.extend(webp_chunk(*b"ANMF", &frame));
    let webp = webp_chunk(*b"RIFF", &riff);
    assert!(matches!(
        detect_panels(&still).unwrap(),
        PanelLayout::Panels(_)
    ));
    assert_eq!(detect_panels(&webp).unwrap(), PanelLayout::WholePage(PAGE));
}
