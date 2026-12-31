use omnileaf_sync_proto::{BookId, Value};

use super::Writer;
use crate::{
    Error,
    store::{
        key::LatestKey,
        reading_state::{ReadingState, reading_state},
    },
};

impl Writer<'_> {
    /// Marks the book read, or unread and on no page, which is written even where no page is known so that it outdates one another device kept earlier.
    #[tracing::instrument(skip_all, fields(%book, is_read))]
    pub fn mark_book(&mut self, book: BookId, is_read: bool) -> Result<(), Error> {
        if is_read {
            self.set_read(book, true)
        } else {
            self.mark_unread(book).map(drop)
        }
    }

    /// Marks the book unread, writing a started one's mark again so that an older Undo leaves it alone, and tells whether it was started.
    pub(super) fn mark_unread(&mut self, book: BookId) -> Result<bool, Error> {
        let was_started = self.is_started(book)?;
        if was_started {
            self.renew(LatestKey::BookRead(book), &Value::Bool(false))?;
        } else {
            self.set_read(book, false)?;
        }
        self.renew(LatestKey::BookPosition(book), &Value::Null)?;
        Ok(was_started)
    }

    fn is_started(&self, book: BookId) -> Result<bool, Error> {
        Ok(reading_state(self.connection, book)?.is_some_and(ReadingState::is_started))
    }
}

#[cfg(test)]
mod tests {
    use omnileaf_sync_proto::{Fingerprint, ImageEntry, MergeClass, Register, Value};

    use super::*;
    use crate::{
        Database,
        scratch::ScratchLibrary,
        store::{
            Clock, ReadingState, Store,
            key::{Key, LatestKey, MaximumKey},
            local::{LocalReplica, current_profile},
            projector, reading_state, register,
        },
    };

    struct ClockAt(u64);

    impl Clock for ClockAt {
        fn now_unix_ms(&self) -> u64 {
            self.0
        }
    }

    struct Replica {
        store: Store,
        _scratch: ScratchLibrary,
    }

    type Kept = (Key, Register);

    impl Replica {
        fn at(name: &str, now_unix_ms: u64) -> Self {
            let scratch = ScratchLibrary::new(name);
            Self {
                store: Store::new(
                    Database::open(&scratch.config).unwrap(),
                    ClockAt(now_unix_ms),
                ),
                _scratch: scratch,
            }
        }

        async fn write(
            &self,
            change: impl FnOnce(&mut Writer<'_>) -> Result<(), Error> + Send + 'static,
        ) {
            self.store.write(change).await.unwrap();
        }

        async fn kept(&self) -> Vec<Kept> {
            self.store
                .database()
                .read(|connection| {
                    let profile = current_profile(connection)?;
                    let mut kept = Vec::new();
                    for key in keys_of_the_book() {
                        let address = key.address(profile);
                        if let Some(held) = register::read(connection, &address)? {
                            let register = Register {
                                class: class_of(key, &held.value),
                                stamp: held.stamp,
                                value: held.value,
                            };
                            kept.push((key, register));
                        }
                    }
                    Ok(kept)
                })
                .await
                .unwrap()
        }

        async fn take(&self, from: Vec<Kept>) {
            self.store
                .database()
                .write(move |transaction| {
                    let profile = current_profile(transaction)?;
                    let seq = LocalReplica::read(transaction)?.next_seq();
                    for (key, register) in from {
                        register::upsert(transaction, &key.address(profile), &register, seq)?;
                    }
                    projector::rebuild(transaction)?;
                    Ok(())
                })
                .await
                .unwrap();
        }

        async fn state(&self) -> Option<ReadingState> {
            self.store
                .database()
                .read(|connection| reading_state(connection, book()))
                .await
                .unwrap()
        }
    }

    fn book() -> BookId {
        BookId::local(&Fingerprint::pmf1([ImageEntry { crc32: 1, size: 1 }]).unwrap())
    }

    fn keys_of_the_book() -> [Key; 3] {
        [
            LatestKey::BookPosition(book()).into(),
            MaximumKey::BookFurthest(book()).into(),
            LatestKey::BookRead(book()).into(),
        ]
    }

    fn class_of(key: Key, value: &[u8]) -> MergeClass {
        match (key, Value::from_cbor(value)) {
            (Key::Maximum(_), Ok(Value::Unsigned(page))) => MergeClass::Maximum {
                rank: page.try_into().unwrap(),
            },
            _ => MergeClass::LastWriterWins,
        }
    }

    fn read_to(page: u32) -> impl FnOnce(&mut Writer<'_>) -> Result<(), Error> + Send + 'static {
        move |writer| {
            writer.set_position(book(), page)?;
            writer.raise_furthest(book(), page)
        }
    }

    fn mark_unread(writer: &mut Writer<'_>) -> Result<(), Error> {
        writer.mark_book(book(), false)
    }

    /// What a third device holds of the book once it has heard from both, in either order.
    async fn heard_in_both_orders(first: &Replica, second: &Replica) -> [Option<ReadingState>; 2] {
        let (one, other) = (first.kept().await, second.kept().await);
        let mut heard = Vec::new();
        for order in [[&one, &other], [&other, &one]] {
            let third = Replica::at("mark-heard-from-both", 0);
            for registers in order {
                third.take(registers.clone()).await;
            }
            heard.push(third.state().await);
        }
        heard.try_into().unwrap()
    }

    const UNREAD: ReadingState = ReadingState {
        position_page: None,
        furthest_page: Some(20),
        is_read: Some(false),
    };

    #[tokio::test]
    async fn stays_unread_whichever_order_an_older_page_from_another_device_arrives_in() {
        let reading = Replica::at("mark-older-reading", 1_000);
        let marking = Replica::at("mark-newer-unread", 2_000);
        reading.write(read_to(20)).await;
        marking.write(mark_unread).await;

        let heard = heard_in_both_orders(&reading, &marking).await;

        assert_eq!(heard, [Some(UNREAD); 2]);
    }

    #[tokio::test]
    async fn starts_again_whichever_order_a_newer_page_from_another_device_arrives_in() {
        let marking = Replica::at("mark-older-unread", 1_000);
        let reading = Replica::at("mark-newer-reading", 2_000);
        marking.write(mark_unread).await;
        reading.write(read_to(20)).await;

        let heard = heard_in_both_orders(&reading, &marking).await;

        let started = ReadingState {
            position_page: Some(20),
            ..UNREAD
        };
        assert_eq!(heard, [Some(started); 2]);
        assert!(started.is_started());
    }
}
