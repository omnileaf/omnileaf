mod bare_cover;
mod cover;
mod cut_page;
mod decode;
mod error;
mod format;
mod page_format;
mod page_size;
mod panel_crop;
mod panel_png;
mod panels;
mod shrink;
mod side_borders;
mod size;
mod thumbnail;
mod transcode;
mod white_borders;

pub use bare_cover::{has_bare_cover_form, is_bare_cover};
pub use cover::{CoverCut, UprightPicture, draw_cover, draw_upright};
pub use error::ImagingError;
pub use format::{ImageFormat, is_whole_jpeg};
pub use page_format::PageFormat;
pub use page_size::page_size;
pub use panel_crop::{
    CropTurn, PanelCrop, PanelCropError, crop_full_size_panel_png, crop_panel_png,
};
pub use panel_png::PanelPng;
pub use panels::{PanelDirection, PanelLayout, PanelRect, PanelRows, detect_panels};
pub use shrink::shrink_page;
pub use side_borders::{BookSideBorders, PageSideBorders, crop_side_borders, measure_side_borders};
pub use size::Size;
pub use thumbnail::{THUMBNAIL_WIDTH, Thumbnail, thumbnail};
pub use transcode::{Transcoded, transcode};
pub use white_borders::crop_white_borders;
