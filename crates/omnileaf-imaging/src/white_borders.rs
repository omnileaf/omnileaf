use std::{ops::Range, slice::ChunksExact};

use crate::{
    ImagingError, Transcoded,
    cut_page::CutPage,
    decode::{Decoded, Source},
};

pub(crate) const CELL_EDGE: usize = 4;
const PAPER_TOLERANCE: u8 = 12;
const SPECK_TOLERANCE: u8 = 48;
const DARKEST_PAPER: u8 = 208;
const MOST_PAPER_TINT: u8 = 24;
pub(crate) const THINNEST_BORDER_SHARE: usize = 100;
pub(crate) const LEAST_KEPT_SHARE: usize = 2;

pub(crate) type Rgb = [u8; 3];

pub fn crop_white_borders(page: &[u8]) -> Result<Option<Transcoded>, ImagingError> {
    let source = Source::probe(page)?;
    let decoded = source.decode(source.size)?;
    let Some(page) = Grid::of(&decoded) else {
        return Ok(None);
    };
    match kept_region(&page).and_then(|kept| page.cut_to(&kept)) {
        Some(cut) => cut.encoded().map(Some),
        None => Ok(None),
    }
}

fn kept_region(page: &Grid<'_>) -> Option<Region> {
    let cells = page.cells(CELL_EDGE);
    let deepest = too_deep_to_crop(cells.height);
    let rows = kept_span(
        page.height,
        (cells.top_border(deepest), cells.bottom_border(deepest)),
    )?;
    let deepest = too_deep_to_crop(cells.width);
    let columns = kept_span(
        page.width,
        (cells.left_border(deepest), cells.right_border(deepest)),
    )?;
    let is_whole = rows == (0..page.height) && columns == (0..page.width);
    (!is_whole).then_some(Region { rows, columns })
}

/// A border this many cells deep already takes more than a page may lose, so looking further in changes nothing.
const fn too_deep_to_crop(cells: usize) -> usize {
    cells / LEAST_KEPT_SHARE + 1
}

fn kept_span(length: usize, (start_cells, end_cells): (usize, usize)) -> Option<Range<usize>> {
    let thinnest = length.div_ceil(THINNEST_BORDER_SHARE);
    let start = (start_cells * CELL_EDGE).min(length);
    let end = length
        .div_ceil(CELL_EDGE)
        .checked_sub(end_cells)?
        .saturating_mul(CELL_EDGE)
        .min(length);
    let start = if start < thinnest { 0 } else { start };
    let end = if length - end < thinnest { length } else { end };
    let kept = start..end;
    (kept.len() * LEAST_KEPT_SHARE >= length).then_some(kept)
}

#[derive(Clone, Copy)]
pub(crate) struct Cell {
    mean: Rgb,
    darkest: Rgb,
    lightest: Rgb,
}

struct CellSum {
    sums: [u64; 3],
    count: u64,
    darkest: Rgb,
    lightest: Rgb,
}

impl CellSum {
    const EMPTY: Self = Self {
        sums: [0; 3],
        count: 0,
        darkest: [u8::MAX; 3],
        lightest: [0; 3],
    };

    fn add(&mut self, [red, green, blue]: Rgb) {
        let [red_sum, green_sum, blue_sum] = self.sums;
        let [darkest_red, darkest_green, darkest_blue] = self.darkest;
        let [lightest_red, lightest_green, lightest_blue] = self.lightest;
        self.sums = [
            red_sum + u64::from(red),
            green_sum + u64::from(green),
            blue_sum + u64::from(blue),
        ];
        self.darkest = [
            darkest_red.min(red),
            darkest_green.min(green),
            darkest_blue.min(blue),
        ];
        self.lightest = [
            lightest_red.max(red),
            lightest_green.max(green),
            lightest_blue.max(blue),
        ];
        self.count += 1;
    }

    fn cell(&self) -> Cell {
        Cell {
            mean: self
                .sums
                .map(|sum| u8::try_from(sum / self.count.max(1)).unwrap_or(u8::MAX)),
            darkest: self.darkest,
            lightest: self.lightest,
        }
    }
}

#[derive(Clone, Copy)]
struct Paper(Rgb);

impl Paper {
    fn of(line: impl Iterator<Item = Cell>) -> Option<Self> {
        let mut summed = CellSum::EMPTY;
        for cell in line {
            summed.add(cell.mean);
        }
        let mean = summed.cell().mean;
        let darkest = mean.into_iter().min()?;
        let lightest = mean.into_iter().max()?;
        (darkest >= DARKEST_PAPER && lightest - darkest <= MOST_PAPER_TINT).then_some(Self(mean))
    }

    fn holds(self, cell: Cell) -> bool {
        self.is_within(cell.mean, PAPER_TOLERANCE)
            && self.is_within(cell.darkest, SPECK_TOLERANCE)
            && self.is_within(cell.lightest, SPECK_TOLERANCE)
    }

    fn is_within(self, colour: Rgb, tolerance: u8) -> bool {
        self.0
            .into_iter()
            .zip(colour)
            .all(|(paper, channel)| paper.abs_diff(channel) <= tolerance)
    }
}

pub(crate) struct Region {
    pub(crate) rows: Range<usize>,
    pub(crate) columns: Range<usize>,
}

pub(crate) struct Grid<'pixels> {
    pixels: &'pixels [Rgb],
    pub(crate) width: usize,
    pub(crate) height: usize,
}

/// A page seen as square cells, each measured only when it is asked for, since a border is read off a page's edges.
pub(crate) struct Cells<'page> {
    page: &'page Grid<'page>,
    edge: usize,
    pub(crate) width: usize,
    height: usize,
}

impl<'pixels> Grid<'pixels> {
    pub(crate) fn of(decoded: &'pixels Decoded) -> Option<Self> {
        let width = usize::try_from(decoded.size.width).ok()?;
        let height = usize::try_from(decoded.size.height).ok()?;
        let (pixels, _) = decoded.rgb.as_chunks::<3>();
        (width > 0 && pixels.len() == width.checked_mul(height)?).then_some(Self {
            pixels,
            width,
            height,
        })
    }

    fn rows(&self) -> ChunksExact<'pixels, Rgb> {
        self.pixels.chunks_exact(self.width)
    }

    pub(crate) fn pixel(&self, x: usize, y: usize) -> Option<Rgb> {
        self.rows().nth(y)?.get(x).copied()
    }

    pub(crate) const fn cells(&self, edge: usize) -> Cells<'_> {
        Cells {
            page: self,
            edge,
            width: self.width.div_ceil(edge),
            height: self.height.div_ceil(edge),
        }
    }

    pub(crate) fn cut_to(&self, kept: &Region) -> Option<CutPage<'pixels>> {
        let rows = self
            .rows()
            .skip(kept.rows.start)
            .take(kept.rows.len())
            .map(|row| row.get(kept.columns.clone()))
            .collect::<Option<Vec<_>>>()?;
        CutPage::of(rows)
    }
}

impl Cells<'_> {
    fn cell(&self, column: usize, row: usize) -> Cell {
        let start = column * self.edge;
        let end = (start + self.edge).min(self.page.width);
        let mut summed = CellSum::EMPTY;
        for line in self.page.rows().skip(row * self.edge).take(self.edge) {
            for pixel in line.get(start..end).unwrap_or_default() {
                summed.add(*pixel);
            }
        }
        summed.cell()
    }

    fn row(&self, row: usize) -> impl Iterator<Item = Cell> {
        (0..self.width).map(move |column| self.cell(column, row))
    }

    fn column(&self, column: usize) -> impl Iterator<Item = Cell> {
        (0..self.height).map(move |row| self.cell(column, row))
    }

    fn top_border(&self, deepest: usize) -> usize {
        self.border_rows((0..self.height).take(deepest))
    }

    fn bottom_border(&self, deepest: usize) -> usize {
        self.border_rows((0..self.height).rev().take(deepest))
    }

    fn border_rows(&self, rows: impl Iterator<Item = usize> + Clone) -> usize {
        let Some(paper) = rows
            .clone()
            .next()
            .and_then(|outermost| Paper::of(self.row(outermost)))
        else {
            return 0;
        };
        rows.take_while(|row| self.row(*row).all(|cell| paper.holds(cell)))
            .count()
    }

    pub(crate) fn left_border(&self, deepest: usize) -> usize {
        self.border_columns(&(0..self.width).take(deepest))
    }

    pub(crate) fn right_border(&self, deepest: usize) -> usize {
        self.border_columns(&(0..self.width).rev().take(deepest))
    }

    fn border_columns(&self, columns: &(impl ExactSizeIterator<Item = usize> + Clone)) -> usize {
        let Some(paper) = columns
            .clone()
            .next()
            .and_then(|outermost| Paper::of(self.column(outermost)))
        else {
            return 0;
        };
        (0..self.height).fold(columns.len(), |border, row| {
            columns
                .clone()
                .take(border)
                .position(|column| !paper.holds(self.cell(column, row)))
                .unwrap_or(border)
        })
    }
}
