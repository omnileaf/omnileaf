use std::{error::Error, io::Cursor, iter, slice};

use omnileaf_imaging::{
    CropTurn, ImagingError, PanelCrop, PanelCropError, PanelRect, Size, crop_full_size_panel_png,
    crop_panel_png as crop_panel, page_size, shrink_page,
};
use proptest::prelude::*;

type Made<T> = Result<T, Box<dyn Error>>;

fn crop_panel_png(bytes: &[u8], crop: PanelCrop) -> Result<Vec<u8>, PanelCropError> {
    crop_panel(bytes, crop).map(|png| png.whole)
}

const PRIVATE: &[u8] = b"private text";
const PNG_SIGNATURE_BYTES: usize = 8;

fn exif(orientation: u8) -> Vec<u8> {
    let mut tiff = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
    tiff.extend_from_slice(&[orientation, 0, 0, 0, 0, 0, 0, 0]);
    tiff
}

fn size(width: u32, height: u32) -> Size {
    Size { width, height }
}

fn crop_of(page_size: Size, [x, y, width, height]: [u32; 4]) -> PanelCrop {
    PanelCrop {
        rect: PanelRect {
            x,
            y,
            width,
            height,
        },
        page_size,
        turn: CropTurn::Upright,
    }
}

const TURNS: [CropTurn; 4] = [
    CropTurn::Upright,
    CropTurn::Quarter,
    CropTurn::Half,
    CropTurn::ThreeQuarters,
];

/// Six pixels in two rows of three, each telling its place by its colour and its transparency.
fn numbered_pixel(place: u8) -> [u8; 4] {
    [place, place * 2, place * 3, place * 30]
}

fn numbered_png(change: impl FnOnce(&mut png::Info<'static>)) -> Made<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut info = png::Info::with_size(3, 2);
    info.color_type = png::ColorType::Rgba;
    change(&mut info);
    let mut encoder = png::Encoder::with_info(&mut bytes, info)?;
    encoder.add_text_chunk("Source".into(), String::from_utf8(PRIVATE.to_vec())?)?;
    let samples: Vec<_> = (1..=6).flat_map(numbered_pixel).collect();
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&samples)?;
    writer.finish()?;
    Ok(bytes)
}

fn right_two_columns() -> PanelCrop {
    crop_of(size(3, 2), [1, 0, 2, 2])
}

fn jpeg(orientations: &[u8], (width, height): (u16, u16), rgb: &[u8]) -> Made<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = jpeg_encoder::Encoder::new(&mut bytes, 100);
    encoder.set_sampling_factor(jpeg_encoder::SamplingFactor::F_1_1);
    for orientation in orientations {
        encoder.add_exif_metadata(&exif(*orientation))?;
    }
    encoder.add_app_segment(2, PRIVATE.to_vec())?;
    encoder.add_app_segment(13, PRIVATE.to_vec())?;
    encoder.encode(rgb, width, height, jpeg_encoder::ColorType::Rgb)?;
    Ok(bytes)
}

/// A JPEG comment and an embedded thumbnail right after the image starts, which the encoder cannot write itself.
fn with_comment_and_thumbnail(jpeg: &[u8]) -> Made<Vec<u8>> {
    let mut thumbnail = b"Exif\0\0".to_vec();
    thumbnail.extend_from_slice(&exif(1));
    thumbnail.extend_from_slice(jpeg);
    let (start, rest) = jpeg.split_at_checked(2).ok_or("no start of image")?;
    let mut bytes = start.to_vec();
    for (marker, payload) in [(0xfe, PRIVATE), (0xe1, thumbnail.as_slice())] {
        let length = u16::try_from(payload.len() + 2)?;
        bytes.extend_from_slice(&[0xff, marker]);
        bytes.extend_from_slice(&length.to_be_bytes());
        bytes.extend_from_slice(payload);
    }
    bytes.extend_from_slice(rest);
    Ok(bytes)
}

fn chunk_names(png: &[u8]) -> Made<Vec<String>> {
    let mut names = Vec::new();
    let mut rest = png.get(PNG_SIGNATURE_BYTES..).ok_or("no signature")?;
    while let Some((length, following)) = rest.split_first_chunk::<4>() {
        let length = usize::try_from(u32::from_be_bytes(*length))?;
        let (name, following) = following
            .split_first_chunk::<4>()
            .ok_or("a chunk without a name")?;
        names.push(String::from_utf8(name.to_vec())?);
        rest = following.get(length + 4..).ok_or("a chunk cut short")?;
    }
    names.dedup();
    Ok(names)
}

fn decoded(png: &[u8]) -> Made<(Size, Vec<u8>)> {
    let mut reader = png::Decoder::new(Cursor::new(png)).read_info()?;
    let mut samples = vec![0; reader.output_buffer_size().ok_or("too large")?];
    let frame = reader.next_frame(&mut samples)?;
    samples.truncate(frame.buffer_size());
    Ok((size(frame.width, frame.height), samples))
}

#[test]
fn copies_the_chosen_pixels_exactly() {
    let png = crop_panel_png(&numbered_png(|_| {}).unwrap(), right_two_columns()).unwrap();

    let expected: Vec<_> = [2, 3, 5, 6].into_iter().flat_map(numbered_pixel).collect();
    assert_eq!(decoded(&png).unwrap(), (size(2, 2), expected));
}

#[test]
fn turns_the_chosen_pixels_with_the_page() {
    let page = numbered_png(|_| {}).unwrap();
    let everything = crop_of(size(3, 2), [0, 0, 3, 2]);

    for (turn, shown, places) in [
        (CropTurn::Upright, size(3, 2), [1, 2, 3, 4, 5, 6]),
        (CropTurn::Quarter, size(2, 3), [4, 1, 5, 2, 6, 3]),
        (CropTurn::Half, size(3, 2), [6, 5, 4, 3, 2, 1]),
        (CropTurn::ThreeQuarters, size(2, 3), [3, 6, 2, 5, 1, 4]),
    ] {
        let png = crop_panel_png(&page, PanelCrop { turn, ..everything }).unwrap();

        let expected: Vec<_> = places.into_iter().flat_map(numbered_pixel).collect();
        assert_eq!(decoded(&png).unwrap(), (shown, expected), "{turn:?}");
    }
}

type Rows = Vec<Vec<[u8; 4]>>;

/// A page whose every pixel tells its own column and row.
fn placed_rows(page: Size) -> Made<Rows> {
    let (width, height) = (u8::try_from(page.width)?, u8::try_from(page.height)?);
    Ok((0..height)
        .map(|y| (0..width).map(|x| [x, y, x ^ y, 200 + x]).collect())
        .collect())
}

fn png_of(page: Size, rows: &Rows) -> Made<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, page.width, page.height);
    encoder.set_color(png::ColorType::Rgba);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(rows.concat().as_flattened())?;
    writer.finish()?;
    Ok(bytes)
}

fn rows_of(png: &[u8]) -> Made<Rows> {
    let (shown, samples) = decoded(png)?;
    let pixels = samples.as_chunks::<4>().0;
    Ok(pixels
        .chunks(usize::try_from(shown.width)?)
        .map(<[_]>::to_vec)
        .collect())
}

/// A picture turned clockwise reads each of its columns, from the bottom up, as a row.
fn turned_clockwise(rows: &Rows, quarters: usize) -> Rows {
    (0..quarters).fold(rows.clone(), |rows, _| {
        let width = rows.first().map_or(0, Vec::len);
        (0..width)
            .map(|column| {
                let from_below = rows.iter().rev();
                from_below
                    .filter_map(|row| row.get(column).copied())
                    .collect()
            })
            .collect()
    })
}

fn size_of(rows: &Rows) -> Made<Size> {
    let width = rows.first().map_or(0, Vec::len);
    Ok(size(u32::try_from(width)?, u32::try_from(rows.len())?))
}

fn cut(rows: &Rows, [x, y, width, height]: [usize; 4]) -> Rows {
    let chosen = rows.iter().skip(y).take(height);
    chosen
        .map(|row| row.iter().skip(x).take(width).copied().collect())
        .collect()
}

/// Where an area of a page lies once the page has been turned clockwise.
fn area_turned_clockwise(page: [usize; 2], area: [usize; 4], quarters: usize) -> [usize; 4] {
    let turned = (0..quarters).fold(
        (page, area),
        |([page_width, page_height], [x, y, width, height]), _| {
            (
                [page_height, page_width],
                [page_height - y - height, x, height, width],
            )
        },
    );
    turned.1
}

const LONGEST_EDGE: u32 = 24;

/// A start and a length inside an edge, which often touch its ends or cover one pixel.
fn part_of(edge: u32) -> impl Strategy<Value = (u32, u32)> {
    (0..edge).prop_flat_map(move |start| {
        let most = edge - start;
        (
            prop_oneof![Just(0), Just(start)],
            prop_oneof![Just(1), Just(most), 1..=most],
        )
    })
}

fn page_and_area() -> impl Strategy<Value = (Size, [u32; 4])> {
    (1..=LONGEST_EDGE, 1..=LONGEST_EDGE).prop_flat_map(|(width, height)| {
        (Just(size(width, height)), part_of(width), part_of(height))
            .prop_map(|(page, (x, width), (y, height))| (page, [x, y, width, height]))
    })
}

proptest! {
    #[test]
    fn a_turned_crop_is_that_area_of_the_turned_page((page, area) in page_and_area()) {
        let rows = placed_rows(page).unwrap();
        let bytes = png_of(page, &rows).unwrap();
        let upright = crop_of(page, area);
        let [width, height] = [page.width, page.height].map(|edge| usize::try_from(edge).unwrap());
        let area = area.map(|edge| usize::try_from(edge).unwrap());

        for (quarters, turn) in TURNS.into_iter().enumerate() {
            let cropped = rows_of(&crop_panel_png(&bytes, PanelCrop { turn, ..upright }).unwrap()).unwrap();

            let shown = turned_clockwise(&rows, quarters);
            let shown_area = area_turned_clockwise([width, height], area, quarters);
            prop_assert_eq!(&cropped, &cut(&shown, shown_area));
            let turned_back = turned_clockwise(&cropped, TURNS.len() - quarters);
            prop_assert_eq!(turned_back, cut(&rows, area));
        }
    }
}

#[test]
fn a_crop_carries_nothing_of_the_pages_metadata() {
    let page = size(16, 16);
    let grey = [127; 16 * 16 * 3];
    let from_jpeg = with_comment_and_thumbnail(&jpeg(&[1], (16, 16), &grey).unwrap()).unwrap();
    let from_png = numbered_png(|info| {
        info.exif_metadata = Some(exif(1).into());
        info.icc_profile = Some(PRIVATE.into());
    })
    .unwrap();
    assert!([&from_jpeg, &from_png].iter().all(|source| {
        source
            .windows(4)
            .any(|bytes| bytes == b"Exif" || bytes == b"eXIf")
    }));

    let crops = [
        crop_panel_png(&from_jpeg, crop_of(page, [2, 2, 8, 8])).unwrap(),
        crop_panel_png(&from_png, right_two_columns()).unwrap(),
    ];

    for png in crops {
        assert_eq!(chunk_names(&png).unwrap(), ["IHDR", "IDAT", "IEND"]);
        assert!(!png.windows(PRIVATE.len()).any(|bytes| bytes == PRIVATE));
    }
}

const RED: [u8; 3] = [250, 0, 0];
const GREEN: [u8; 3] = [0, 250, 0];
const BLUE: [u8; 3] = [0, 0, 250];
const WHITE: [u8; 3] = [250, 250, 250];
/// What each EXIF orientation shows at the upper left, upper right, lower left and lower right of the quartered page.
const SHOWN_QUARTERS: [(u8, [[u8; 3]; 4]); 8] = [
    (1, [RED, GREEN, BLUE, WHITE]),
    (2, [GREEN, RED, WHITE, BLUE]),
    (3, [WHITE, BLUE, GREEN, RED]),
    (4, [BLUE, WHITE, RED, GREEN]),
    (5, [RED, BLUE, GREEN, WHITE]),
    (6, [BLUE, RED, WHITE, GREEN]),
    (7, [WHITE, GREEN, BLUE, RED]),
    (8, [GREEN, WHITE, RED, BLUE]),
];

/// A page of four flat quarters and its size as shown.
fn quartered_jpeg(orientation: u8) -> Made<(Vec<u8>, Size)> {
    let rgb: Vec<u8> = [[RED, GREEN], [BLUE, WHITE]]
        .into_iter()
        .flat_map(|halves| iter::repeat_n(halves.map(|colour| [colour; 16]), 8))
        .flatten()
        .flatten()
        .flatten()
        .collect();
    let page = if orientation < 5 {
        size(32, 16)
    } else {
        size(16, 32)
    };
    Ok((jpeg(&[orientation], (32, 16), &rgb)?, page))
}

fn is_nearly(pixel: &[u8], wanted: [u8; 3]) -> bool {
    pixel.iter().zip(wanted).all(|(a, b)| a.abs_diff(b) < 12)
}

#[test]
fn turns_a_jpeg_on_from_how_its_file_turns_it() {
    for (orientation, upright) in SHOWN_QUARTERS {
        let (source, page) = quartered_jpeg(orientation).unwrap();
        let everything = crop_of(page, [0, 0, page.width, page.height]);
        let mut wanted = upright;

        for turn in TURNS {
            let png = crop_panel_png(&source, PanelCrop { turn, ..everything }).unwrap();

            let (shown, samples) = decoded(&png).unwrap();
            let pixels = samples.as_chunks::<3>().0;
            let middles = [(1, 1), (3, 1), (1, 3), (3, 3)].map(|(across, down)| {
                let (x, y) = (shown.width * across / 4, shown.height * down / 4);
                pixels[usize::try_from(y * shown.width + x).unwrap()]
            });
            assert!(
                middles
                    .iter()
                    .zip(wanted)
                    .all(|(pixel, colour)| is_nearly(pixel, colour)),
                "orientation {orientation} turned {turn:?} shows {middles:?}, not {wanted:?}"
            );
            let [upper_left, upper_right, lower_left, lower_right] = wanted;
            wanted = [lower_left, upper_left, lower_right, upper_right];
        }
    }
}

#[test]
fn crops_a_jpeg_a_single_pixel_wide_or_high() {
    let shades: Vec<[u8; 4]> = (0..10).map(|place| [place * 24; 4]).collect();
    let column: Rows = shades.iter().map(|shade| vec![*shade]).collect();
    let row: Rows = vec![shades.clone()];
    let rgb: Vec<u8> = shades.iter().flat_map(|[level, ..]| [*level; 3]).collect();

    for (stored, rows) in [((1, 10), column), ((10, 1), row)] {
        for (orientation, quarters_to_show) in [(1, 0), (6, 1), (3, 2), (8, 3)] {
            let source = jpeg(&[orientation], stored, &rgb).unwrap();
            let page = size_of(&turned_clockwise(&rows, quarters_to_show)).unwrap();
            let everything = crop_of(page, [0, 0, page.width, page.height]);

            for (quarters, turn) in TURNS.into_iter().enumerate() {
                let cropped = crop_panel_png(&source, PanelCrop { turn, ..everything }).unwrap();

                let (shown, samples) = decoded(&cropped).unwrap();
                let wanted = turned_clockwise(&rows, quarters_to_show + quarters);
                let pixels = samples.as_chunks::<3>().0.iter();
                assert_eq!(shown, size_of(&wanted).unwrap());
                assert!(
                    pixels
                        .zip(wanted.iter().flatten())
                        .all(|(pixel, [level, ..])| is_nearly(pixel, [*level; 3])),
                    "{stored:?} in orientation {orientation} turned {turn:?} shows {samples:?}"
                );
            }
        }
    }
}

/// The size a webview short of memory draws a large JPEG at, in eighths of its own.
fn in_eighths(page: Size, eighths: u32) -> Size {
    size(
        (page.width * eighths).div_ceil(8),
        (page.height * eighths).div_ceil(8),
    )
}

#[test]
fn takes_the_own_pixels_of_a_jpeg_the_webview_drew_smaller() {
    let rgb = vec![120; 101 * 67 * 3];
    for (orientation, page) in [(1, size(101, 67)), (6, size(67, 101))] {
        let source = jpeg(&[orientation], (101, 67), &rgb).unwrap();
        for eighths in 1..=8 {
            let drawn = in_eighths(page, eighths);

            let png =
                crop_panel_png(&source, crop_of(drawn, [0, 0, drawn.width, drawn.height])).unwrap();

            assert_eq!(page_size(&png).unwrap(), page);
        }
        let half_across = size(page.width.div_ceil(2), page.height);
        assert!(matches!(
            crop_panel_png(&source, crop_of(half_across, [0, 0, 1, 1])),
            Err(PanelCropError::SourceMismatch)
        ));
    }
}

#[test]
fn crops_a_turned_jpeg_as_it_is_shown() {
    for (orientation, shown) in SHOWN_QUARTERS {
        let (source, page) = quartered_jpeg(orientation).unwrap();
        let (right, below) = (page.width / 2, page.height / 2);

        let corners = [(0, 0), (right, 0), (0, below), (right, below)].map(|(x, y)| {
            let crop = crop_of(page, [x + 2, y + 2, 4, 4]);
            let (cropped, samples) = decoded(&crop_panel_png(&source, crop).unwrap()).unwrap();
            assert_eq!(cropped, size(4, 4));
            samples
        });

        for (samples, expected) in corners.iter().zip(shown) {
            assert!(
                samples
                    .as_chunks::<3>()
                    .0
                    .iter()
                    .all(|pixel| is_nearly(pixel, expected)),
                "orientation {orientation} shows {expected:?}, not {:?}",
                &samples[..3]
            );
        }
    }
}

#[test]
fn refuses_a_page_whose_shown_pixels_cannot_be_told() {
    let conflicting = jpeg(&[3, 1], (3, 2), &[127; 18]).unwrap();
    let unknown = jpeg(&[9], (3, 2), &[127; 18]).unwrap();
    let turned_png = numbered_png(|info| info.exif_metadata = Some(exif(3).into())).unwrap();

    for page in [conflicting, unknown, turned_png, b"not an image".to_vec()] {
        assert!(matches!(
            crop_panel_png(&page, right_two_columns()),
            Err(PanelCropError::Unsupported)
        ));
    }
}

#[test]
fn refuses_a_crop_outside_the_page_or_of_another_page() {
    let page = numbered_png(|_| {}).unwrap();

    for rect in [
        [1, 0, 0, 2],
        [1, 0, 2, 0],
        [2, 0, 2, 2],
        [1, 1, 2, 2],
        [u32::MAX, 0, 2, 2],
        [1, 0, u32::MAX, u32::MAX],
    ] {
        assert!(matches!(
            crop_panel_png(&page, crop_of(size(3, 2), rect)),
            Err(PanelCropError::InvalidBounds)
        ));
    }
    assert!(matches!(
        crop_panel_png(&page, crop_of(size(8, 2), [1, 0, 2, 2])),
        Err(PanelCropError::SourceMismatch)
    ));
}

#[test]
fn a_crafted_huge_crop_is_refused_before_anything_is_allocated_for_it() {
    let everywhere = crop_of(size(u32::MAX, u32::MAX), [0, 0, u32::MAX, u32::MAX]);

    let refused = crop_panel_png(&numbered_png(|_| {}).unwrap(), everywhere).unwrap_err();

    assert!(refused.is_too_large());
}

#[test]
fn a_header_claiming_a_huge_image_is_refused_before_it_is_decoded() {
    let claimed = size(1_000_000, 1_000_000);
    let mut hostile = Vec::new();
    let mut encoder = png::Encoder::new(&mut hostile, claimed.width, claimed.height);
    encoder.set_color(png::ColorType::Rgba);
    let mut writer = encoder.write_header().unwrap();
    writer.write_chunk(png::chunk::IDAT, &[]).unwrap();
    writer.write_chunk(png::chunk::IEND, &[]).unwrap();
    drop(writer);

    let refused = crop_panel_png(&hostile, crop_of(claimed, [0, 0, 1, 1])).unwrap_err();

    assert!(refused.is_too_large());
    assert_eq!(page_size(&hostile).unwrap(), claimed);
}

#[test]
fn large_metadata_it_does_not_need_does_not_stop_a_crop() {
    let page = numbered_png(|info| {
        info.icc_profile = Some(vec![0; 2 * 1024 * 1024].into());
        info.exif_metadata = Some(exif(1).into());
    })
    .unwrap();

    assert!(crop_panel_png(&page, right_two_columns()).is_ok());
}

/// As many pixels as the reader shows of one page.
const LARGEST_PAGE: (u16, u16) = (5000, 8000);

/// Rows whose every pixel differs from the ones beside and below it.
fn large_samples((width, height): (u16, u16), channels: usize) -> Vec<u8> {
    let row_bytes = usize::from(width) * channels;
    (0..usize::from(height))
        .flat_map(|row| (0..=u8::MAX).cycle().skip(row % 256).take(row_bytes))
        .collect()
}

fn large_png(page: (u16, u16), colour: png::ColorType) -> Made<(Vec<u8>, Vec<u8>)> {
    let samples = large_samples(page, colour.samples());
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, page.0.into(), page.1.into());
    encoder.set_color(colour);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&samples)?;
    writer.finish()?;
    Ok((bytes, samples))
}

#[test]
fn takes_the_whole_of_the_largest_page_the_reader_shows() {
    let (width, height) = LARGEST_PAGE;
    let page = size(width.into(), height.into());
    let everything = crop_of(page, [0, 0, page.width, page.height]);

    for colour in [
        png::ColorType::Grayscale,
        png::ColorType::Rgb,
        png::ColorType::Rgba,
    ] {
        let (source, samples) = large_png(LARGEST_PAGE, colour).unwrap();

        let png = crop_panel_png(&source, everything).unwrap();

        let (shown, saved) = decoded(&png).unwrap();
        assert_eq!(shown, page, "{colour:?}");
        assert!(saved == samples, "{colour:?} lost pixels");
    }
}

#[test]
fn takes_the_whole_of_a_large_jpeg_in_the_channels_it_holds() {
    let page = size(4000, 6000);
    let everything = crop_of(page, [0, 0, page.width, page.height]);
    let stored = (4000, 6000);

    for (kind, channels, sampling) in [
        (
            jpeg_encoder::ColorType::Luma,
            1,
            jpeg_encoder::SamplingFactor::F_1_1,
        ),
        (
            jpeg_encoder::ColorType::Rgb,
            3,
            jpeg_encoder::SamplingFactor::F_1_1,
        ),
        (
            jpeg_encoder::ColorType::Rgb,
            3,
            jpeg_encoder::SamplingFactor::F_2_2,
        ),
    ] {
        let mut source = Vec::new();
        let mut encoder = jpeg_encoder::Encoder::new(&mut source, 90);
        encoder.set_sampling_factor(sampling);
        encoder.set_progressive(channels == 1 || sampling == jpeg_encoder::SamplingFactor::F_2_2);
        encoder
            .encode(&vec![90; 4000 * 6000 * channels], stored.0, stored.1, kind)
            .unwrap();

        let (shown, samples) = decoded(&crop_panel_png(&source, everything).unwrap()).unwrap();

        assert_eq!(shown, page);
        assert_eq!(samples.len(), 4000 * 6000 * channels);
        assert!(samples.iter().all(|sample| sample.abs_diff(90) < 3));
    }
}

#[test]
fn takes_the_whole_of_a_large_progressive_colour_jpeg() {
    const COLOURS: [[u8; 3]; 4] = [[200, 40, 40], [40, 160, 60], [50, 60, 190], [230, 220, 90]];

    for (width, height, sampling) in [
        (4000, 6000, jpeg_encoder::SamplingFactor::F_1_1),
        (5160, 7740, jpeg_encoder::SamplingFactor::F_2_2),
    ] {
        let colour_at =
            |x: u16, y: u16| COLOURS[usize::from(x / 1000 % 2) + 2 * usize::from(y / 1000 % 2)];
        let samples: Vec<_> = (0..height)
            .flat_map(|y| (0..width).flat_map(move |x| colour_at(x, y)))
            .collect();
        let mut source = Vec::new();
        let mut encoder = jpeg_encoder::Encoder::new(&mut source, 95);
        encoder.set_sampling_factor(sampling);
        encoder.set_progressive(true);
        encoder
            .encode(&samples, width, height, jpeg_encoder::ColorType::Rgb)
            .unwrap();
        let page = size(width.into(), height.into());
        let everything = crop_of(page, [0, 0, page.width, page.height]);

        let (shown, taken) = decoded(&crop_panel_png(&source, everything).unwrap()).unwrap();

        assert_eq!(shown, page);
        let row = usize::from(width) * 3;
        for (x, y) in [
            (500, 500),
            (1500, 500),
            (500, 1500),
            (1500, 3500),
            (3500, 5500),
        ] {
            let at = usize::from(y) * row + usize::from(x) * 3;
            for (sample, wanted) in taken[at..at + 3].iter().zip(colour_at(x, y)) {
                assert!(sample.abs_diff(wanted) < 4, "{x} by {y}");
            }
        }
    }
}

/// Four areas of plain colour, as a progressive JPEG with full colour in every pixel.
fn progressive_jpeg(width: u16, height: u16) -> Made<Vec<u8>> {
    let samples: Vec<_> = (0..height)
        .flat_map(|y| {
            (0..width).flat_map(move |x| {
                [
                    if x < width / 2 { 40 } else { 200 },
                    90,
                    if y < height / 2 { 60 } else { 180 },
                ]
            })
        })
        .collect();
    let mut bytes = Vec::new();
    let mut encoder = jpeg_encoder::Encoder::new(&mut bytes, 90);
    encoder.set_sampling_factor(jpeg_encoder::SamplingFactor::F_1_1);
    encoder.set_progressive(true);
    encoder.encode(&samples, width, height, jpeg_encoder::ColorType::Rgb)?;
    Ok(bytes)
}

fn claiming(mut jpeg: Vec<u8>, (width, height): (u16, u16)) -> Made<Vec<u8>> {
    const PROGRESSIVE_FRAME: [u8; 2] = [0xff, 0xc2];
    const BYTES_BEFORE_SIZE: usize = 5;
    let frame = jpeg
        .windows(2)
        .position(|marker| marker == PROGRESSIVE_FRAME)
        .ok_or("no progressive frame")?;
    let at = frame + BYTES_BEFORE_SIZE;
    let claimed = [height.to_be_bytes(), width.to_be_bytes()].concat();
    jpeg.splice(at..at + claimed.len(), claimed).for_each(drop);
    Ok(jpeg)
}

#[test]
fn refuses_a_large_progressive_jpeg_that_is_cut_off() {
    let page = size(4000, 6000);
    let mut source = progressive_jpeg(4000, 6000).unwrap();
    let everything = crop_of(page, [0, 0, page.width, page.height]);
    assert!(crop_panel_png(&source, everything).is_ok());

    source.truncate(source.len() / 2);

    let refused = crop_panel_png(&source, everything).unwrap_err();
    assert!(!refused.is_too_large());
}

#[test]
fn a_progressive_jpeg_that_claims_more_pixels_than_it_holds_stays_within_the_limit() {
    let small = progressive_jpeg(64, 64).unwrap();
    let crop_when_claiming = |width: u16, height: u16| {
        let page = size(width.into(), height.into());
        let corner = crop_of(page, [page.width - 2, page.height - 2, 2, 2]);
        crop_panel_png(&claiming(small.clone(), (width, height)).unwrap(), corner)
    };

    let filled_up = crop_when_claiming(4000, 6000).unwrap();
    let refused = crop_when_claiming(60_000, 60_000).unwrap_err();

    assert_eq!(page_size(&filled_up).unwrap(), size(2, 2));
    assert!(refused.is_too_large());
}

#[test]
fn a_large_crop_comes_with_a_smaller_picture_of_the_same_pixels() {
    let page = size(4001, 6001);
    let quarters = |x: usize, y: usize| match (x < 2000, y < 3000) {
        (true, true) => 10,
        (false, true) => 90,
        (true, false) => 170,
        (false, false) => 250,
    };
    let samples: Vec<u8> = (0..6001)
        .flat_map(|y| (0..4001).map(move |x| quarters(x, y)))
        .collect();
    let mut source = Vec::new();
    let mut writer = png::Encoder::new(&mut source, page.width, page.height)
        .write_header()
        .unwrap();
    writer.write_image_data(&samples).unwrap();
    writer.finish().unwrap();
    let everything = crop_of(page, [0, 0, page.width, page.height]);
    let turned = PanelCrop {
        turn: CropTurn::Quarter,
        ..everything
    };

    for (crop, shown, corners) in [
        (everything, size(2001, 3001), [10, 90, 170, 250]),
        (turned, size(3001, 2001), [170, 10, 250, 90]),
    ] {
        let png = crop_panel(&source, crop).unwrap();

        let (smaller, samples) = decoded(&png.smaller.unwrap()).unwrap();
        assert_eq!(smaller, shown);
        let [width, height] =
            [shown.width, shown.height].map(|edge| usize::try_from(edge).unwrap());
        let places = [0, width - 1, (height - 1) * width, height * width - 1];
        assert_eq!(places.map(|place| samples[place]), corners);
        let middle = samples[width / 4];
        assert!(
            corners.contains(&middle),
            "{middle} is no shade of the page"
        );
    }
}

#[test]
fn an_ordinary_crop_is_looked_at_as_it_is() {
    let png = crop_panel(&numbered_png(|_| {}).unwrap(), right_two_columns()).unwrap();

    assert_eq!(png.smaller, None);
}

#[test]
fn a_crop_chosen_on_a_smaller_copy_is_taken_from_the_page_at_its_own_size() {
    let page = size(12, 8);
    let rows = placed_rows(page).unwrap();
    let bytes = png_of(page, &rows).unwrap();
    let copy = size(9, 6);

    for (chosen, taken) in [
        ([0, 0, 9, 6], [0, 0, 12, 8]),
        ([3, 3, 3, 3], [4, 4, 4, 4]),
        ([1, 1, 1, 1], [1, 1, 2, 2]),
        ([8, 5, 1, 1], [10, 6, 2, 2]),
    ] {
        let png = crop_full_size_panel_png(&bytes, crop_of(copy, chosen)).unwrap();

        assert_eq!(
            rows_of(&png.whole).unwrap(),
            cut(&rows, taken),
            "{chosen:?}"
        );
    }
    assert!(matches!(
        crop_full_size_panel_png(&bytes, crop_of(size(0, 0), [0, 0, 1, 1])),
        Err(PanelCropError::InvalidBounds)
    ));
    let (turned, page) = quartered_jpeg(6).unwrap();
    assert!(matches!(
        crop_full_size_panel_png(&turned, crop_of(page, [0, 0, 1, 1])),
        Err(PanelCropError::Unsupported)
    ));
}

fn everything_on((width, height): (u16, u16)) -> PanelCrop {
    let page = size(width.into(), height.into());
    crop_of(page, [0, 0, page.width, page.height])
}

#[test]
fn a_large_jpeg_with_its_colours_in_separate_scans_is_not_saved_in_wrong_ones() {
    const COLOUR: [u8; 3] = [200, 40, 90];
    let stored = (6400, 10000);
    let samples = COLOUR.repeat(6400 * 10000);
    let [in_one_scan, in_three] = [false, true].map(|is_split| {
        let mut source = Vec::new();
        let mut encoder = jpeg_encoder::Encoder::new(&mut source, 90);
        encoder.set_sampling_factor(jpeg_encoder::SamplingFactor::F_2_2);
        encoder.set_optimized_huffman_tables(is_split);
        encoder
            .encode(&samples, stored.0, stored.1, jpeg_encoder::ColorType::Rgb)
            .unwrap();
        source
    });

    let saved = crop_panel_png(&in_one_scan, everything_on(stored)).unwrap();
    let refused = crop_panel_png(&in_three, everything_on(stored));

    let (_, pixels) = decoded(&saved).unwrap();
    assert!(is_nearly(&pixels[..3], COLOUR));
    assert!(refused.is_err_and(|error| error.is_too_large()));
}

const SEQUENTIAL_FRAME: u8 = 0xc0;
const LOSSLESS_FRAME: u8 = 0xc3;
const BLOCK_EDGE: u8 = 8;
/// How many bits follow the one code that changes a channel's level.
const STEP_BITS: u8 = 6;
const ONE_SCAN: [u8; 10] = [3, 1, 0, 2, 0, 3, 0, 0, 63, 0];

fn segment(marker: u8, payload: &[u8]) -> Made<Vec<u8>> {
    let length = u16::try_from(payload.len() + 2)?;
    Ok([&[0xff, marker], &length.to_be_bytes(), payload].concat())
}

/// Everything ahead of the first scan of a JPEG whose channels are sampled as given.
fn jpeg_headers(frame: u8, (width, height): (u16, u16), sampling: &[u8]) -> Made<Vec<u8>> {
    const FLAT: [u8; 65] = {
        let mut table = [BLOCK_EDGE; 65];
        table[0] = 0;
        table
    };
    let sides = [height.to_be_bytes(), width.to_be_bytes()].concat();
    let components = (1..)
        .zip(sampling)
        .flat_map(|(id, factors)| [id, *factors, 0]);
    let header: Vec<u8> = iter::once(8)
        .chain(sides)
        .chain([u8::try_from(sampling.len())?])
        .chain(components)
        .collect();
    let brightness_codes = [&[0, 1, 1][..], &[0; 14], &[0, STEP_BITS]].concat();
    let detail_codes = [&[0x10, 1][..], &[0; 16]].concat();
    Ok([
        segment(0xdb, &FLAT)?,
        segment(frame, &header)?,
        segment(0xc4, &brightness_codes)?,
        segment(0xc4, &detail_codes)?,
    ]
    .concat())
}

/// A JPEG of so few bytes for its size that nothing but its headers tells how much memory it takes.
fn crafted_jpeg(
    frame: u8,
    (width, height): (u16, u16),
    channels: u8,
    scans: &[Vec<u8>],
) -> Made<Vec<u8>> {
    let sampling = vec![0x11; channels.into()];
    let mut jpeg = vec![0xff, 0xd8];
    jpeg.extend(jpeg_headers(frame, (width, height), &sampling)?);
    let bits = if frame == LOSSLESS_FRAME {
        usize::from(width) * usize::from(height)
    } else {
        usize::from(width).div_ceil(8) * usize::from(height).div_ceil(8) * 2
    };
    for scan in scans {
        let held = usize::from(*scan.first().ok_or("an empty scan")?);
        jpeg.extend(segment(0xda, scan)?);
        jpeg.extend(iter::repeat_n(0, (bits * held).div_ceil(8)));
    }
    jpeg.extend([0xff, 0xd9]);
    Ok(jpeg)
}

#[test]
fn refuses_a_jpeg_whose_separate_scans_would_be_kept_whole() {
    let stored = (9000, 9100);
    let scans = [1, 2, 3].map(|channel| vec![1, channel, 0, 0, 63, 0]);
    let source = crafted_jpeg(SEQUENTIAL_FRAME, stored, 3, &scans).unwrap();
    let first_scan = source
        .windows(2)
        .position(|marker| marker == [0xff, 0xda])
        .unwrap();
    let mut hidden = source.clone();
    hidden.insert(first_scan + 1, 0);

    for (page, kind) in [(source, "plain"), (hidden, "with a byte inside a marker")] {
        assert!(page.len() < 1024 * 1024);
        let refused = crop_panel_png(&page, everything_on(stored));
        assert!(refused.is_err_and(|error| error.is_too_large()), "{kind}");
    }
}

/// A comment holding one image and the headers of another, told apart only by a decoder that reads a byte too many from the short segment ahead of it.
fn jpeg_of_two_faces(outer: (u16, u16), inner: (u16, u16)) -> Made<Vec<u8>> {
    const LONGEST_PAYLOAD: usize = 65_532;
    let outside = [
        jpeg_headers(SEQUENTIAL_FRAME, outer, &[0x11; 3])?,
        segment(0xda, &ONE_SCAN)?,
        vec![0xff, 0xd9],
    ]
    .concat();
    let mut comment = [vec![0, 2], segment(0xfe, &[0; 2000])?].concat();
    let left = LONGEST_PAYLOAD - comment.len() - 4;
    comment.extend([0xff, 0xfe]);
    comment.extend(u16::try_from(2 + left + outside.len())?.to_be_bytes());
    comment.resize(LONGEST_PAYLOAD, 0);
    let mut jpeg = [
        vec![0xff, 0xd8],
        segment(0xe0, &[0; 4])?,
        segment(0xfe, &comment)?,
        outside,
        jpeg_headers(SEQUENTIAL_FRAME, inner, &[0x11; 3])?,
    ]
    .concat();
    let blocks = usize::from(inner.0).div_ceil(8) * usize::from(inner.1).div_ceil(8);
    for channel in 1..=3 {
        jpeg.extend(segment(0xda, &[1, channel, 0, 0, 63, 0])?);
        jpeg.extend(iter::repeat_n(0, blocks.div_ceil(4)));
    }
    jpeg.extend([0xff, 0xd9]);
    Ok(jpeg)
}

#[test]
fn refuses_a_jpeg_that_shows_its_two_decoders_different_images() {
    let seen = (9000, 5000);

    for hidden in [(12000, 12000), seen] {
        let source = jpeg_of_two_faces(seen, hidden).unwrap();

        let refused = crop_panel_png(&source, everything_on(seen)).unwrap_err();

        assert!(refused.is_too_large(), "{hidden:?}: {refused:?}");
    }
}

/// Two stripes of brightness.
const STRIPES: [u8; 2] = [178, 128];
/// As wide as one unit of a JPEG with a colour stored at twice the size of its brightness.
const STRIPE_EDGE: u16 = 16;

/// Grey stripes whose brightness is stored at half the size of one of its colours.
fn striped_jpeg_of_small_brightness((width, height): (u16, u16)) -> Made<Vec<u8>> {
    const BRIGHTER: &str = "1011001000000000000";
    const DARKER: &str = "1000110100000000000";
    let units =
        usize::from(width.div_ceil(STRIPE_EDGE)) * usize::from(height.div_ceil(STRIPE_EDGE));
    let bits: Vec<u8> = [BRIGHTER, DARKER]
        .repeat(units / 2)
        .concat()
        .bytes()
        .map(|bit| bit - b'0')
        .collect();
    let pixels = bits
        .chunks(8)
        .map(|byte| byte.iter().fold(0, |byte, bit| byte << 1 | bit) << (8 - byte.len()));
    Ok([
        vec![0xff, 0xd8],
        jpeg_headers(SEQUENTIAL_FRAME, (width, height), &[0x11, 0x22, 0x11])?,
        segment(0xda, &ONE_SCAN)?,
        pixels.collect(),
        vec![0xff, 0xd9],
    ]
    .concat())
}

#[test]
fn a_large_jpeg_with_its_brightness_stored_small_is_not_saved_in_wrong_colours() {
    let last_stripes = |stored| {
        let source = striped_jpeg_of_small_brightness(stored).unwrap();
        crop_panel_png(&source, everything_on(stored)).map(|png| {
            let (_, pixels) = decoded(&png).unwrap();
            let middle = usize::from(STRIPE_EDGE) / 2;
            [3, 1].map(|halves| pixels[pixels.len() - halves * middle * 3])
        })
    };

    let small = last_stripes((704, 912)).unwrap();
    let large = last_stripes((7008, 9008));

    assert!(
        iter::zip(small, STRIPES).all(|(saved, stored)| saved.abs_diff(stored) < 3),
        "{small:?}"
    );
    assert!(
        large.as_ref().is_err_and(PanelCropError::is_too_large),
        "stripes of {STRIPES:?} saved as {large:?}"
    );
}

#[test]
fn refuses_a_lossless_jpeg_that_takes_more_memory_than_its_pixels() {
    let grey = vec![1, 1, 0, 1, 0, 0];
    let colour = vec![3, 1, 0, 2, 0, 3, 0, 1, 0, 0];

    for (channels, scan, fits, stored) in [
        (1, grey, (6000, 7000), (7000, 9000)),
        (3, colour, (3000, 4000), (5000, 8900)),
    ] {
        let source =
            crafted_jpeg(LOSSLESS_FRAME, stored, channels, slice::from_ref(&scan)).unwrap();
        let fitting = crafted_jpeg(LOSSLESS_FRAME, fits, channels, slice::from_ref(&scan)).unwrap();

        let refused = crop_panel_png(&source, everything_on(stored));

        assert!(
            refused.is_err_and(|error| error.is_too_large()),
            "{channels}"
        );
        assert!(matches!(
            shrink_page(&source, 40_000_000),
            Err(ImagingError::TooLarge { .. })
        ));
        assert!(
            crop_panel_png(&fitting, everything_on(fits)).is_ok(),
            "{channels}"
        );
    }
}

#[test]
fn tells_a_picture_too_large_to_make_from_a_page_too_large_to_read() {
    let (width, height) = LARGEST_PAGE;
    let mut state = 0x9e37_79b9_u32;
    let noise: Vec<u8> = iter::repeat_with(|| {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        state.to_le_bytes()
    })
    .take(usize::from(width) * usize::from(height))
    .flatten()
    .collect();
    let mut source = Vec::new();
    let mut encoder = png::Encoder::new(&mut source, width.into(), height.into());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::NoCompression);
    let mut writer = encoder.write_header().unwrap();
    writer.write_image_data(&noise).unwrap();
    writer.finish().unwrap();
    drop(noise);
    let everything = everything_on(LARGEST_PAGE);
    let corner = crop_of(everything.page_size, [0, 0, 2500, 4000]);

    let refused = crop_panel_png(&source, everything).unwrap_err();

    assert!(matches!(refused, PanelCropError::PictureTooLarge));
    assert!(refused.is_too_large());
    assert!(crop_panel_png(&source, corner).is_ok());
}
