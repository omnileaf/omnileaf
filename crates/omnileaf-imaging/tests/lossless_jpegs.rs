#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the images are generated in memory, so a failure should stop the test"
)]

use std::fmt::Debug;

use omnileaf_imaging::{
    CropTurn, ImagingError, PanelCrop, PanelRect, Size, crop_panel_png, detect_panels,
    measure_side_borders, shrink_page, thumbnail,
};

const SIZE: Size = Size {
    width: 320,
    height: 480,
};
const GREY: u8 = 1;
const COLOUR: u8 = 3;
/// The precisions a lossless JPEG is found in, and one of fewer bits than a byte.
const PRECISIONS: [u8; 4] = [4, 8, 12, 16];
/// What a decoder can divide the sides of any other JPEG by.
const SCALE_DIVISORS: [u32; 4] = [1, 2, 4, 8];
/// Every level of four bits has an equal in each of the precisions, this far from the next in eight.
const LEVEL_STEP: u32 = 17;
const PAPER: u8 = 255;
const BORDER: u32 = 60;
/// Each of the 17 sizes a difference can have is told by a code of this many bits.
const CODE_BITS: u8 = 5;
const DIFFERENCE_SIZES: u8 = 17;

#[derive(Default)]
struct Bits {
    bytes: Vec<u8>,
    held: u32,
    count: u8,
}

impl Bits {
    fn push(&mut self, value: u32, count: u8) {
        self.held = self.held << count | value;
        self.count += count;
        while self.count >= 8 {
            self.count -= 8;
            let byte = u8::try_from(self.held >> self.count & 0xff).unwrap();
            self.bytes.push(byte);
            if byte == 0xff {
                self.bytes.push(0);
            }
        }
        self.held &= (1 << self.count) - 1;
    }

    fn finished(mut self) -> Vec<u8> {
        self.push(0, 7);
        self.bytes
    }
}

fn segment(marker: u8, payload: &[u8]) -> Vec<u8> {
    let length = u16::try_from(payload.len() + 2).unwrap();
    [&[0xff, marker], &length.to_be_bytes(), payload].concat()
}

/// Two drawn blocks on white paper, with a shade that changes from row to row, as levels of four bits.
fn level(channel: u8, x: u32, y: u32) -> u8 {
    let is_paper = !(BORDER..SIZE.width - BORDER).contains(&x)
        || !(40..SIZE.height - 40).contains(&y)
        || (230..250).contains(&y);
    if is_paper {
        return PAPER;
    }
    let shade = (x / 20 + y / 30 * (u32::from(channel) + 1)) % 12;
    u8::try_from(shade * LEVEL_STEP).unwrap()
}

/// Differences are told in 16 bits whatever the precision, so one past half their range is told as the way round it.
fn wrapped(difference: i32) -> i16 {
    let [_, _, high, low] = difference.to_be_bytes();
    i16::from_be_bytes([high, low])
}

fn lossless_jpeg(
    size: Size,
    channels: u8,
    precision: u8,
    level: impl Fn(u8, u32, u32) -> u8,
) -> Vec<u8> {
    let most = (1_u32 << precision) - 1;
    let sample = |channel, x, y| {
        i32::try_from(u32::from(level(channel, x, y)) * most / u32::from(u8::MAX)).unwrap()
    };
    let mut bits = Bits::default();
    for y in 0..size.height {
        for x in 0..size.width {
            for channel in 0..channels {
                let predicted = match (x, y) {
                    (0, 0) => 1 << (precision - 1),
                    (0, _) => sample(channel, x, y - 1),
                    _ => sample(channel, x - 1, y),
                };
                let difference = wrapped(sample(channel, x, y) - predicted);
                let magnitude = u32::from(difference.unsigned_abs());
                let length = u8::try_from(u32::BITS - magnitude.leading_zeros()).unwrap();
                bits.push(length.into(), CODE_BITS);
                if (1..16).contains(&length) {
                    let extra = if difference < 0 {
                        (1 << length) - 1 - magnitude
                    } else {
                        magnitude
                    };
                    bits.push(extra, length);
                }
            }
        }
    }
    let edge = |length: u32| u16::try_from(length).unwrap().to_be_bytes();
    let frame = [
        &[precision][..],
        &edge(size.height),
        &edge(size.width),
        &[channels],
        &(1..=channels)
            .flat_map(|id| [id, 0x11, 0])
            .collect::<Vec<_>>(),
    ]
    .concat();
    let mut codes = vec![0; 17];
    codes[usize::from(CODE_BITS)] = DIFFERENCE_SIZES;
    codes.extend(0..DIFFERENCE_SIZES);
    let scan = [
        &[channels][..],
        &(1..=channels).flat_map(|id| [id, 0]).collect::<Vec<_>>(),
        &[1, 0, 0],
    ]
    .concat();
    [
        vec![0xff, 0xd8],
        segment(0xc3, &frame),
        segment(0xc4, &codes),
        segment(0xda, &scan),
        bits.finished(),
        vec![0xff, 0xd9],
    ]
    .concat()
}

/// The same picture in a format that is always decoded whole.
fn png(channels: u8) -> Vec<u8> {
    let mut page = Vec::new();
    let mut encoder = png::Encoder::new(&mut page, SIZE.width, SIZE.height);
    encoder.set_color(if channels == GREY {
        png::ColorType::Grayscale
    } else {
        png::ColorType::Rgb
    });
    let samples: Vec<u8> = (0..SIZE.height)
        .flat_map(|y| (0..SIZE.width).map(move |x| (x, y)))
        .flat_map(|(x, y)| (0..channels).map(move |channel| level(channel, x, y)))
        .collect();
    let mut writer = encoder.write_header().unwrap();
    writer.write_image_data(&samples).unwrap();
    writer.finish().unwrap();
    page
}

/// Every kind of lossless page beside the same picture as a PNG.
fn pages() -> impl Iterator<Item = (String, Vec<u8>, Vec<u8>)> {
    [GREY, COLOUR].into_iter().flat_map(|channels| {
        PRECISIONS.into_iter().map(move |precision| {
            (
                format!("{channels} channels of {precision} bits"),
                lossless_jpeg(SIZE, channels, precision, level),
                png(channels),
            )
        })
    })
}

/// Which pages, each at every one of these, come out other than the picture they hold.
fn wrong<Out: PartialEq, At: Copy + Debug>(
    at: &[At],
    make: impl Fn(&[u8], At) -> Option<Out>,
) -> Vec<String> {
    pages()
        .flat_map(|(kind, page, picture)| {
            at.iter()
                .filter(|at| {
                    let expected = make(&picture, **at);
                    assert!(expected.is_some());
                    make(&page, **at) != expected
                })
                .map(|at| format!("{kind} at {at:?}"))
                .collect::<Vec<_>>()
        })
        .collect()
}

#[test]
fn shrinks_a_lossless_page_to_the_whole_picture() {
    let wrong = wrong(&SCALE_DIVISORS, |page, divisor| {
        let pixels = SIZE.pixels() / u64::from(divisor * divisor);
        shrink_page(page, pixels).ok().map(|shrunk| shrunk.bytes)
    });

    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn makes_a_thumbnail_of_the_whole_lossless_page() {
    let wrong = wrong(&SCALE_DIVISORS, |page, divisor| {
        thumbnail(page, SIZE.width / divisor).ok()
    });

    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn finds_the_side_borders_of_a_lossless_page() {
    let wrong = wrong(&[SIZE], |page, _| measure_side_borders(page).ok());

    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn finds_the_panels_of_a_lossless_page() {
    let wrong = wrong(&[SIZE], |page, _| detect_panels(page).ok());

    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn saves_a_panel_of_a_lossless_page_in_its_own_shades() {
    let rect = PanelRect {
        x: 40,
        y: 200,
        width: 200,
        height: 100,
    };

    let wrong = wrong(&[rect], |page, rect| {
        let crop = PanelCrop {
            rect,
            page_size: SIZE,
            turn: CropTurn::Upright,
        };
        crop_panel_png(page, crop).ok().map(|panel| panel.whole)
    });

    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn refuses_a_lossless_page_that_takes_more_memory_for_its_depth() {
    let size = Size {
        width: 3400,
        height: 3400,
    };
    let page = |precision| lossless_jpeg(size, COLOUR, precision, |_, _, _| PAPER);

    assert!(shrink_page(&page(8), 1_000_000).is_ok());
    assert!(matches!(
        shrink_page(&page(16), 1_000_000),
        Err(ImagingError::TooLarge { .. })
    ));
}
