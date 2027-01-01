use omnileaf_sync_proto::{BookId, ChosenCover, MergeClass, SeriesId, Value};

use super::Writer;
use crate::{
    Error,
    catalog::book_to_read,
    store::{
        key::{Key, SeriesEditKey},
        series_cover::{self, CoverOrigin, CoverPicture, SeriesCoverChange},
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

    pub(super) fn change_series_cover(
        &mut self,
        series: SeriesId,
        change: &SeriesCoverChange,
    ) -> Result<(), Error> {
        match change {
            SeriesCoverChange::Original => self.use_original_cover(series),
            SeriesCoverChange::Chosen(origin, picture) => {
                self.choose_series_cover(series, *origin, picture)
            }
        }
    }

    /// Whether a page listed of a book of the series is still that page, its file being the one it was listed from.
    pub fn still_holds_page(
        &self,
        series: SeriesId,
        book: BookId,
        rev: u32,
    ) -> Result<bool, Error> {
        Ok(book_to_read(self.connection, book)?
            .is_some_and(|found| found.series == series && found.rev == rev))
    }

    /// Writes nothing over a cover that reads the same, which may hold items only a later version knows.
    fn write_cover(&mut self, series: SeriesId, value: &Value) -> Result<(), Error> {
        let key = Key::from(SeriesEditKey::Cover(series));
        let held = self
            .register_at(key)?
            .and_then(|register| Value::from_cbor(&register.value).ok())
            .unwrap_or(Value::Null);
        let shown = ChosenCover::read(&held);
        if held == *value || (shown.is_some() && shown == ChosenCover::read(value)) {
            return Ok(());
        }
        self.write(key, MergeClass::LastWriterWins, value)
    }
}
