#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "the pages are generated in memory, so a failure should stop the test"
)]

use std::ops::Range;

use image_webp::{ColorType as WebpColour, WebPEncoder};
use jpeg_decoder::PixelFormat;
use jpeg_encoder::{ChromaSubsamplingMethod, ColorType, Encoder, SamplingFactor};
use omnileaf_imaging::{
    BookSideBorders, PageFormat, crop_side_borders, crop_white_borders, measure_side_borders,
};
use proptest::prelude::*;

type Rgb = [u8; 3];

const CELL: usize = 4;
const JPEG_QUALITY: u8 = 90;
const PNG_WIDER_THAN_A_JPEG: usize = 65_600;

#[derive(Clone, Debug, PartialEq, Eq)]
struct Page {
    width: usize,
    height: usize,
    pixels: Vec<Rgb>,
}

#[derive(Clone, Copy, Debug)]
enum Stored {
    Png,
    Webp,
    Jpeg {
        chroma: SamplingFactor,
        is_progressive: bool,
    },
}

const STORED: [Stored; 6] = [
    Stored::Png,
    Stored::Webp,
    Stored::Jpeg {
        chroma: SamplingFactor::R_4_2_0,
        is_progressive: false,
    },
    Stored::Jpeg {
        chroma: SamplingFactor::R_4_4_4,
        is_progressive: false,
    },
    Stored::Jpeg {
        chroma: SamplingFactor::R_4_2_0,
        is_progressive: true,
    },
    Stored::Jpeg {
        chroma: SamplingFactor::R_4_4_4,
        is_progressive: true,
    },
];

#[derive(Clone, Debug)]
struct Drawing {
    width: usize,
    height: usize,
    margins: [usize; 4],
    paper: Rgb,
    ink: Rgb,
    grain: u8,
    specks: Vec<(usize, usize, u8)>,
    is_grey: bool,
}

impl Drawing {
    fn page(&self) -> Page {
        let [top, right, bottom, left] = self.margins;
        let mut pixels = Vec::with_capacity(self.width * self.height);
        for row in 0..self.height {
            for column in 0..self.width {
                let is_paper = row < top
                    || column < left
                    || row + bottom >= self.height
                    || column + right >= self.width;
                let drawn = if is_paper { self.paper } else { self.ink };
                let noise = (row * 7919 + column * 104_729 + row * column) % 251;
                let noise = u8::try_from(noise).unwrap().checked_rem(self.grain);
                let shade = drawn.map(|level| level.saturating_sub(noise.unwrap_or(0)));
                pixels.push(if self.is_grey { [shade[0]; 3] } else { shade });
            }
        }
        for &(column, row, level) in &self.specks {
            pixels[row % self.height * self.width + column % self.width] = [level; 3];
        }
        Page {
            width: self.width,
            height: self.height,
            pixels,
        }
    }
}

impl Page {
    fn is_grey(&self) -> bool {
        self.pixels.iter().all(|[r, g, b]| r == g && g == b)
    }

    fn cut(&self, rows: Range<usize>, columns: &Range<usize>) -> Self {
        Self {
            width: columns.len(),
            height: rows.len(),
            pixels: rows
                .flat_map(|row| &self.pixels[row * self.width..][columns.clone()])
                .copied()
                .collect(),
        }
    }

    fn stored(&self, stored: Stored) -> Vec<u8> {
        let (width, height) = (
            u32::try_from(self.width).unwrap(),
            u32::try_from(self.height).unwrap(),
        );
        let samples = self.pixels.as_flattened();
        let mut bytes = Vec::new();
        match stored {
            Stored::Png => {
                let mut encoder = png::Encoder::new(&mut bytes, width, height);
                encoder.set_color(png::ColorType::Rgb);
                let mut writer = encoder.write_header().unwrap();
                writer.write_image_data(samples).unwrap();
                writer.finish().unwrap();
            }
            Stored::Webp => WebPEncoder::new(&mut bytes)
                .encode(samples, width, height, WebpColour::Rgb8)
                .unwrap(),
            Stored::Jpeg {
                chroma,
                is_progressive,
            } => {
                let mut encoder = Encoder::new(&mut bytes, JPEG_QUALITY);
                encoder.set_sampling_factor(chroma);
                encoder.set_progressive(is_progressive);
                self.encoded(encoder);
            }
        }
        bytes
    }

    fn encoded(&self, encoder: Encoder<&mut Vec<u8>>) {
        let (width, height) = (
            u16::try_from(self.width).unwrap(),
            u16::try_from(self.height).unwrap(),
        );
        if self.is_grey() {
            let levels: Vec<u8> = self.pixels.iter().map(|[level, ..]| *level).collect();
            encoder.encode(&levels, width, height, ColorType::Luma)
        } else {
            encoder.encode(self.pixels.as_flattened(), width, height, ColorType::Rgb)
        }
        .unwrap();
    }

    fn encoded_in_one_piece(&self) -> Vec<u8> {
        let mut bytes = Vec::new();
        let mut encoder = Encoder::new(&mut bytes, JPEG_QUALITY);
        encoder.set_sampling_factor(SamplingFactor::F_2_2);
        encoder.set_chroma_subsampling_method(ChromaSubsamplingMethod::Average);
        self.encoded(encoder);
        bytes
    }

    fn mean_darkest_lightest(&self, column: usize, row: usize) -> [Rgb; 3] {
        let across = column * CELL..((column + 1) * CELL).min(self.width);
        let down = row * CELL..((row + 1) * CELL).min(self.height);
        let cell = self.cut(down, &across).pixels;
        let levels = |channel: usize| cell.iter().map(move |pixel| pixel[channel]);
        let mean = |channel| {
            let sum: usize = levels(channel).map(usize::from).sum();
            u8::try_from(sum / cell.len()).unwrap()
        };
        [
            [0, 1, 2].map(mean),
            [0, 1, 2].map(|channel| levels(channel).min().unwrap()),
            [0, 1, 2].map(|channel| levels(channel).max().unwrap()),
        ]
    }

    /// Every cell of the page measured, then the rows and columns to keep read off them, with nothing left out for speed.
    fn kept_by_measuring_all_of_it(&self) -> [Option<Range<usize>>; 2] {
        let (across, down) = (self.width.div_ceil(CELL), self.height.div_ceil(CELL));
        let cells: Vec<Vec<[Rgb; 3]>> = (0..down)
            .map(|row| {
                (0..across)
                    .map(|column| self.mean_darkest_lightest(column, row))
                    .collect()
            })
            .collect();
        let turned: Vec<Vec<[Rgb; 3]>> = (0..across)
            .map(|column| cells.iter().map(|row| row[column]).collect())
            .collect();
        [
            kept(self.height, border_lines(&cells)),
            kept(self.width, border_lines(&turned)),
        ]
    }

    fn cropped_by_measuring_all_of_it(&self) -> Option<Self> {
        let [rows, columns] = self.kept_by_measuring_all_of_it();
        let (rows, columns) = rows.zip(columns)?;
        let is_whole = rows.len() == self.height && columns.len() == self.width;
        (!is_whole).then(|| self.cut(rows, &columns))
    }
}

fn border_lines(lines: &[Vec<[Rgb; 3]>]) -> (usize, usize) {
    let border = |outermost: &[[Rgb; 3]], lines: &mut dyn Iterator<Item = &Vec<[Rgb; 3]>>| {
        let paper: [usize; 3] = [0, 1, 2].map(|channel| {
            let sum: usize = outermost
                .iter()
                .map(|cell| usize::from(cell[0][channel]))
                .sum();
            sum / outermost.len()
        });
        let (darkest, lightest) = (*paper.iter().min().unwrap(), *paper.iter().max().unwrap());
        if darkest < 208 || lightest - darkest > 24 {
            return 0;
        }
        lines
            .take_while(|line| {
                line.iter().all(|cell| {
                    cell.iter().zip([12, 48, 48]).all(|(levels, tolerance)| {
                        levels
                            .iter()
                            .zip(paper)
                            .all(|(level, paper)| paper.abs_diff(usize::from(*level)) <= tolerance)
                    })
                })
            })
            .count()
    };
    (
        border(&lines[0], &mut lines.iter()),
        border(&lines[lines.len() - 1], &mut lines.iter().rev()),
    )
}

fn kept(length: usize, (start, end): (usize, usize)) -> Option<Range<usize>> {
    let thinnest = length.div_ceil(100);
    let start = (start * CELL).min(length);
    let end = ((length.div_ceil(CELL) - end) * CELL).min(length);
    let start = if start < thinnest { 0 } else { start };
    let end = if length - end < thinnest { length } else { end };
    (end.saturating_sub(start) * 2 >= length).then_some(start..end)
}

fn decoded(stored: &[u8]) -> Page {
    let (width, height, pixels): (usize, usize, Vec<u8>) = match PageFormat::sniff(stored).unwrap()
    {
        PageFormat::Jpeg => {
            let mut decoder = jpeg_decoder::Decoder::new(stored);
            let samples = decoder.decode().unwrap();
            let info = decoder.info().unwrap();
            let samples = match info.pixel_format {
                PixelFormat::L8 => samples.iter().flat_map(|level| [*level; 3]).collect(),
                PixelFormat::RGB24 | PixelFormat::L16 | PixelFormat::CMYK32 => samples,
            };
            (info.width.into(), info.height.into(), samples)
        }
        PageFormat::Png => {
            let mut reader = png::Decoder::new(std::io::Cursor::new(stored))
                .read_info()
                .unwrap();
            let mut samples = vec![0; reader.output_buffer_size().unwrap()];
            let frame = reader.next_frame(&mut samples).unwrap();
            let samples = match frame.color_type {
                png::ColorType::Grayscale => samples.iter().flat_map(|level| [*level; 3]).collect(),
                _ => samples,
            };
            (
                usize::try_from(frame.width).unwrap(),
                usize::try_from(frame.height).unwrap(),
                samples,
            )
        }
        PageFormat::Webp => {
            let mut decoder = image_webp::WebPDecoder::new(std::io::Cursor::new(stored)).unwrap();
            let mut samples = vec![0; decoder.output_buffer_size().unwrap()];
            decoder.read_image(&mut samples).unwrap();
            let (width, height) = decoder.dimensions();
            (
                usize::try_from(width).unwrap(),
                usize::try_from(height).unwrap(),
                samples,
            )
        }
        other => unreachable!("no page here is stored as {other:?}"),
    };
    Page {
        width,
        height,
        pixels: pixels.as_chunks::<3>().0.to_vec(),
    }
}

/// The reference crops and encodes the plain way, so this holds the fast way to the same pixels.
fn crops_as_the_plain_way_does(stored: &[u8]) -> bool {
    let expected = decoded(stored)
        .cropped_by_measuring_all_of_it()
        .map(|cut| decoded(&cut.encoded_in_one_piece()));
    let cropped = crop_white_borders(stored)
        .unwrap()
        .map(|cropped| decoded(&cropped.bytes));
    let size = |page: &Option<Page>| page.as_ref().map(|page| (page.width, page.height));
    assert_eq!(size(&cropped), size(&expected));
    assert!(cropped == expected, "the pixels differ");
    cropped.is_some()
}

fn drawings(most: usize) -> impl Strategy<Value = Drawing> {
    (8..most, 8..most).prop_flat_map(|(width, height)| {
        (
            prop::array::uniform4(0..width.min(height) / 3),
            200_u8..=255,
            prop::array::uniform3(0_u8..30),
            any::<Rgb>(),
            0_u8..40,
            prop::collection::vec((any::<usize>(), any::<usize>(), any::<u8>()), 0..4),
            any::<bool>(),
        )
            .prop_map(
                move |(margins, light, tint, ink, grain, specks, is_grey)| Drawing {
                    width,
                    height,
                    margins,
                    paper: tint.map(|darker| light.saturating_sub(darker)),
                    ink,
                    grain,
                    specks,
                    is_grey,
                },
            )
    })
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(192))]

    #[test]
    fn crops_any_page_to_the_same_pixels_as_the_plain_way(
        drawing in drawings(420),
        stored in prop::sample::select(&STORED),
    ) {
        crops_as_the_plain_way_does(&drawing.page().stored(stored));
    }

    #[test]
    fn crops_the_sides_of_a_book_of_one_page_to_the_same_pixels_as_the_plain_way(
        drawing in drawings(420),
    ) {
        let page = drawing.page();
        let stored = page.stored(Stored::Png);
        let [_, columns] = page.kept_by_measuring_all_of_it();
        let expected = columns
            .filter(|columns| columns.len() < page.width)
            .map(|columns| decoded(&page.cut(0..page.height, &columns).encoded_in_one_piece()));

        let book = BookSideBorders::of_pages([measure_side_borders(&stored).unwrap()]);
        let cropped = crop_side_borders(&stored, book)
            .unwrap()
            .map(|cropped| decoded(&cropped.bytes));

        prop_assert!(cropped == expected);
    }
}

#[test]
fn crops_pages_of_every_format_and_length_to_the_same_pixels_as_the_plain_way() {
    for height in [40, 159, 160, 161, 287, 288, 289, 1300, 2700] {
        for (is_grey, stored) in [false, true]
            .into_iter()
            .flat_map(|is_grey| STORED.map(|stored| (is_grey, stored)))
        {
            let page = Drawing {
                width: 333,
                height,
                margins: [8, 21, 8, 30],
                paper: [250, 247, 240],
                ink: [90, 140, 30],
                grain: 11,
                specks: vec![(3, 5, 215)],
                is_grey,
            }
            .page();

            assert!(
                crops_as_the_plain_way_does(&page.stored(stored)),
                "{height} rows, grey: {is_grey}, {stored:?}"
            );
        }
    }
}

#[test]
fn leaves_a_page_blank_or_nearly_all_margin_as_the_plain_way_does() {
    for ink_rows in 0..=60 {
        let page = Drawing {
            width: 61,
            height: 103,
            margins: [103 - ink_rows, 0, 0, 0],
            paper: [255; 3],
            ink: [20; 3],
            grain: 0,
            specks: Vec::new(),
            is_grey: true,
        }
        .page();

        crops_as_the_plain_way_does(&page.stored(Stored::Png));
    }
}

#[test]
fn keeps_every_pixel_of_a_cropped_page_too_wide_for_a_jpeg() {
    for is_grey in [false, true] {
        let page = Drawing {
            width: PNG_WIDER_THAN_A_JPEG,
            height: 60,
            margins: [8, 0, 8, 0],
            paper: [255; 3],
            ink: [20, 60, 90],
            grain: 9,
            specks: Vec::new(),
            is_grey,
        }
        .page();

        let cropped = crop_white_borders(&page.stored(Stored::Png))
            .unwrap()
            .unwrap();

        assert_eq!(cropped.format, PageFormat::Png);
        assert!(
            decoded(&cropped.bytes) == page.cropped_by_measuring_all_of_it().unwrap(),
            "the pixels differ, grey: {is_grey}"
        );
    }
}
