use omnileaf_sync_proto::{MergeClass, SeriesId, Value};

use super::Writer;
use crate::{
    Error,
    store::{
        key::{Key, SeriesEditKey},
        series_cover::{self, CoverOrigin, CoverPicture},
    },
};

impl Writer<'_> {
    /// Shows a picture as the cover of a series, kept before the series names it so that no cover is ever without its picture.
    #[tracing::instrument(skip_all, fields(%series))]
    pub fn choose_series_cover(
        &mut self,
        series: SeriesId,
        origin: CoverOrigin,
        picture: &CoverPicture,
    ) -> Result<(), Error> {
        self.guarded(|writer| {
            series_cover::keep(writer.connection, picture)?;
            writer.write_cover(series, &origin.showing(picture.name()).into())?;
            series_cover::forget_unless_shown(writer.connection, picture.name())
        })
    }

    /// Shows the cover of a series' own files again.
    #[tracing::instrument(skip_all, fields(%series))]
    pub fn use_original_cover(&mut self, series: SeriesId) -> Result<(), Error> {
        self.write_cover(series, &Value::Null)
    }

    fn write_cover(&mut self, series: SeriesId, value: &Value) -> Result<(), Error> {
        let key = Key::from(SeriesEditKey::Cover(series));
        let held = self
            .register_at(key)?
            .and_then(|register| Value::from_cbor(&register.value).ok())
            .unwrap_or(Value::Null);
        if held == *value {
            return Ok(());
        }
        self.write(key, MergeClass::LastWriterWins, value)
    }
}
