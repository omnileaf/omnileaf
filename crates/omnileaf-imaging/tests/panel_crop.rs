use std::{error::Error, io::Cursor};

use omnileaf_imaging::{PanelCrop, PanelCropError, PanelRect, Size, crop_panel_png, page_size};

type Made<T> = Result<T, Box<dyn Error>>;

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
    }
}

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

/// A page of four flat quarters, which the eight EXIF orientations each show in another arrangement.
#[test]
fn crops_a_turned_jpeg_as_it_is_shown() {
    const RED: [u8; 3] = [250, 0, 0];
    const GREEN: [u8; 3] = [0, 250, 0];
    const BLUE: [u8; 3] = [0, 0, 250];
    const WHITE: [u8; 3] = [250, 250, 250];
    let (width, height) = (32_u16, 16_u16);
    let quarters = [[RED, GREEN], [BLUE, WHITE]];
    let rgb: Vec<u8> = (0..usize::from(height))
        .flat_map(|y| (0..usize::from(width)).map(move |x| quarters[y / 8][x / 16]))
        .flatten()
        .collect();

    for (orientation, shown) in [
        (1, [RED, GREEN, BLUE, WHITE]),
        (2, [GREEN, RED, WHITE, BLUE]),
        (3, [WHITE, BLUE, GREEN, RED]),
        (4, [BLUE, WHITE, RED, GREEN]),
        (5, [RED, BLUE, GREEN, WHITE]),
        (6, [BLUE, RED, WHITE, GREEN]),
        (7, [WHITE, GREEN, BLUE, RED]),
        (8, [GREEN, WHITE, RED, BLUE]),
    ] {
        let page = if orientation < 5 {
            size(32, 16)
        } else {
            size(16, 32)
        };
        let source = jpeg(&[orientation], (width, height), &rgb).unwrap();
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
                    .all(|pixel| pixel.iter().zip(expected).all(|(a, b)| a.abs_diff(b) < 12)),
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
