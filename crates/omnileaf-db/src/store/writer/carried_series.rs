use omnileaf_sync_proto::{MergeClass, ProfileId, Register, Value};

use super::Writer;
use crate::{
    Error,
    catalog::{SeriesMoves, remember_earlier_series},
    store::{
        projector, register,
        series_carry::{
            CopyTime, SeriesCopy, StillLacking, copies_still_lacking, series_still_lacking,
        },
    },
};

impl Writer<'_> {
    pub(crate) fn remember_joined_series(&self, rescanned: &SeriesMoves) -> Result<(), Error> {
        remember_earlier_series(self.connection, rescanned, rescanned)
    }

    /// Fills in all that is lacking at once, for a restore, which is one whole.
    pub(crate) fn fill_in_joined_series(&mut self, rescanned: &SeriesMoves) -> Result<(), Error> {
        self.remember_joined_series(rescanned)?;
        let lacking = series_still_lacking(self.connection, rescanned)?;
        self.fill_in_lacking(&lacking)
    }

    pub(crate) fn fill_in_lacking(&mut self, lacking: &StillLacking) -> Result<(), Error> {
        let copies = copies_still_lacking(self.connection, lacking)?;
        self.carry_series_settings(&copies)
    }

    /// Writes each copy as this device's own change, numbered as every other, whichever device made the edit copied, since a device tells others only of its own.
    #[tracing::instrument(skip_all, fields(copies = copies.len()))]
    pub(crate) fn carry_series_settings(&mut self, copies: &[SeriesCopy]) -> Result<(), Error> {
        self.guarded(|writer| copies.iter().try_for_each(|copy| writer.write_copy(copy)))
    }

    fn write_copy(&mut self, copy: &SeriesCopy) -> Result<(), Error> {
        let stamp = match copy.time {
            CopyTime::OfTheEdit(edited_at) => self.local.stamp_at(edited_at),
            CopyTime::Now => self.local.stamp(self.now_unix_ms)?,
        };
        let register = Register {
            class: MergeClass::LastWriterWins,
            stamp,
            value: copy.value.clone(),
        };
        let address = copy.key.address(copy.profile);
        if !register::upsert(self.connection, &address, &register, self.local.next_seq())? {
            return Ok(());
        }
        self.local.advance_seq_saturating();
        let is_shown = [ProfileId::shared(), self.local.profile()].contains(&address.profile);
        if is_shown && let Ok(value) = Value::from_cbor(&copy.value) {
            projector::project(self.connection, copy.key, &value)?;
            self.changed.insert(copy.key);
        }
        Ok(())
    }
}
