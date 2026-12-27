use omnileaf_sync_proto::{MergeClass, ProfileId, Register, Value};

use super::Writer;
use crate::{
    Error,
    store::{
        projector, register,
        series_carry::{CopyTime, SeriesCopy},
    },
};

impl Writer<'_> {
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
