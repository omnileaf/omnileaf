use std::ops::Range;

use crate::{
    ImagingError, Size,
    decode::{Source, as_u64},
    white_borders::Grid,
};

const SAMPLE_EDGE: u16 = 512;
const LIGHT_PAPER: u8 = 205;
const GUTTER_SPECK_DIVISOR: usize = 100;
const MIN_GUTTER_EDGE: usize = 3;
const MAX_PANELS: usize = 24;
const MIN_PANEL_EDGE: usize = 12;
const MAX_PANEL_ASPECT: usize = 8;
const ROW_ALIGNMENT_DIVISOR: usize = 10;
const PANEL_INK_DIVISOR: usize = 10;

/// A crop in original page pixels, measured from the top-left corner.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PanelRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// Horizontal reading order within each top-to-bottom row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PanelDirection {
    LeftToRight,
    RightToLeft,
}

/// The result of looking for rectangular panels separated by light gutters.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PanelLayout {
    WholePage(Size),
    Panels(PanelRows),
}

/// Direction-independent panel geometry grouped into reading rows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PanelRows(Vec<Vec<PanelRect>>);

impl PanelRows {
    /// Return panels in top-to-bottom row order with the requested direction within each row.
    #[must_use]
    pub fn ordered(&self, direction: PanelDirection) -> Vec<PanelRect> {
        let mut panels = Vec::new();
        for row in &self.0 {
            match direction {
                PanelDirection::LeftToRight => panels.extend(row.iter().copied()),
                PanelDirection::RightToLeft => panels.extend(row.iter().rev().copied()),
            }
        }
        panels
    }
}

/// Detect panels in an encoded JPEG, PNG or WebP page, returning the full page when separation is unclear.
pub fn detect_panels(page: &[u8]) -> Result<PanelLayout, ImagingError> {
    let source = Source::probe(page)?;
    if !source.has_still_panel_coordinates()? {
        return Ok(PanelLayout::WholePage(source.size));
    }
    let longest = source.size.width.max(source.size.height);
    let reduction = longest.div_ceil(u32::from(SAMPLE_EDGE));
    let decoded = source.decode(Size {
        width: source.size.width.div_ceil(reduction),
        height: source.size.height.div_ceil(reduction),
    })?;
    if !decoded.is_upright {
        return Ok(PanelLayout::WholePage(source.size));
    }
    let pixels = Grid::of(&decoded).ok_or(ImagingError::Damaged {
        format: source.format,
    })?;
    let ink = InkMap::sample(&pixels);
    Ok(ink
        .panel_rows(source.size, &pixels)
        .map_or(PanelLayout::WholePage(source.size), PanelLayout::Panels))
}

struct InkMap {
    cells: Vec<bool>,
    width: usize,
    height: usize,
    step: usize,
}

struct PanelGeometry<'a> {
    rows: &'a Range<usize>,
    columns: Range<usize>,
}

struct PageGeometry {
    original: Size,
    decoded_width: usize,
    decoded_height: usize,
}

impl InkMap {
    fn sample(pixels: &Grid<'_, [u8; 3]>) -> Self {
        let step = pixels
            .width
            .max(pixels.height)
            .div_ceil(usize::from(SAMPLE_EDGE));
        let width = pixels.width.div_ceil(step);
        let height = pixels.height.div_ceil(step);
        let cells = (0..height)
            .flat_map(|y| (0..width).map(move |x| cell_has_ink(pixels, step, x, y)))
            .collect();
        Self {
            cells,
            width,
            height,
            step,
        }
    }

    fn panel_rows(&self, original: Size, decoded: &Grid<'_, [u8; 3]>) -> Option<PanelRows> {
        let page = PageGeometry {
            original,
            decoded_width: decoded.width,
            decoded_height: decoded.height,
        };
        let mut remaining = MAX_PANELS;
        let mut layout = Vec::new();
        for rows in self.horizontal_bands(0..self.height, 0..self.width)? {
            let columns = ink_bands(
                rows.len(),
                (0..self.width).map(|x| rows.clone().filter(|&y| self.has_ink(x, y)).count()),
            )?;
            remaining = remaining.checked_sub(columns.len())?;
            let panels = columns
                .into_iter()
                .map(|columns| {
                    self.panel(
                        PanelGeometry {
                            rows: &rows,
                            columns,
                        },
                        &page,
                    )
                })
                .collect::<Option<Vec<_>>>()?;
            if panels.is_empty() {
                return None;
            }
            layout.push(panels);
        }
        (MAX_PANELS - remaining >= 2).then_some(PanelRows(layout))
    }

    fn panel(
        &self,
        PanelGeometry { rows, columns }: PanelGeometry<'_>,
        page: &PageGeometry,
    ) -> Option<PanelRect> {
        let bands = self.horizontal_bands(rows.clone(), columns.clone())?;
        let [ink_rows] = bands.as_slice() else {
            return None;
        };
        let alignment_slack = rows.len() / ROW_ALIGNMENT_DIVISOR;
        if ink_rows.start > alignment_slack || rows.len() - ink_rows.end > alignment_slack {
            return None;
        }
        let rows = rows.start + ink_rows.start..rows.start + ink_rows.end;
        let shorter = rows.len().min(columns.len());
        let longer = rows.len().max(columns.len());
        if shorter < MIN_PANEL_EDGE || longer > shorter * MAX_PANEL_ASPECT {
            return None;
        }
        let ink: usize = rows.clone().map(|y| self.row_ink(y, columns.clone())).sum();
        if ink * PANEL_INK_DIVISOR < rows.len() * columns.len() {
            return None;
        }
        let x = self.original_edge(columns.start, page.decoded_width, page.original.width);
        let y = self.original_edge(rows.start, page.decoded_height, page.original.height);
        Some(PanelRect {
            x,
            y,
            width: self.original_edge(columns.end, page.decoded_width, page.original.width) - x,
            height: self.original_edge(rows.end, page.decoded_height, page.original.height) - y,
        })
    }

    fn horizontal_bands(
        &self,
        rows: Range<usize>,
        columns: Range<usize>,
    ) -> Option<Vec<Range<usize>>> {
        ink_bands(
            columns.len(),
            rows.map(|y| self.row_ink(y, columns.clone())),
        )
    }

    fn row_ink(&self, y: usize, columns: Range<usize>) -> usize {
        columns.filter(|&x| self.has_ink(x, y)).count()
    }

    fn has_ink(&self, x: usize, y: usize) -> bool {
        self.cells.get(y * self.width + x).copied().unwrap_or(false)
    }

    fn original_edge(&self, cell: usize, decoded: usize, original: u32) -> u32 {
        let offset = as_u64((cell * self.step).min(decoded));
        u32::try_from(offset * u64::from(original) / as_u64(decoded)).unwrap_or(original)
    }
}

fn cell_has_ink(pixels: &Grid<'_, [u8; 3]>, step: usize, x: usize, y: usize) -> bool {
    let left = x * step;
    let top = y * step;
    let right = (left + step).min(pixels.width) - 1;
    let bottom = (top + step).min(pixels.height) - 1;
    [(left, top), (right, top), (left, bottom), (right, bottom)]
        .into_iter()
        .filter_map(|(x, y)| pixels.pixel(x, y))
        .filter(|channels| channels.iter().any(|&channel| channel < LIGHT_PAPER))
        .take(2)
        .count()
        == 2
}

fn ink_bands(
    line_length: usize,
    ink_per_line: impl Iterator<Item = usize>,
) -> Option<Vec<Range<usize>>> {
    let ink_lines = ink_per_line.enumerate().filter_map(|(line, count)| {
        (count > line_length.div_ceil(GUTTER_SPECK_DIVISOR)).then_some(line)
    });
    let mut bands: Vec<Range<usize>> = Vec::new();
    for line in ink_lines {
        if let Some(band) = bands.last_mut()
            && line - band.end < MIN_GUTTER_EDGE
        {
            band.end = line + 1;
        } else {
            if bands.len() == MAX_PANELS {
                return None;
            }
            bands.push(line..line + 1);
        }
    }
    Some(bands)
}
