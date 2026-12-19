use crate::{
    adult_content::AdultTreatment,
    catalog::{Inclusion, PersonRole, SeriesOrder, SortDirection},
    library_view::{LibraryDisplay, LibraryGrouping},
};

use super::super::model::FolderKind;

/// Pairs each stored value with the one byte version 2 writes for it, which never changes.
macro_rules! byte_codes {
    ($name:ident, $type:ty, [$($variant:path => $code:literal),+ $(,)?]) => {
        pub(super) mod $name {
            use super::*;

            pub(in super::super) const fn byte(value: $type) -> u8 {
                match value {
                    $($variant => $code,)+
                }
            }

            pub(in super::super) const fn of(byte: u8) -> Option<$type> {
                match byte {
                    $($code => Some($variant),)+
                    _ => None,
                }
            }
        }
    };
}

byte_codes!(role, PersonRole, [
    PersonRole::Writer => 0,
    PersonRole::Penciller => 1,
    PersonRole::Inker => 2,
    PersonRole::Colourist => 3,
    PersonRole::Letterer => 4,
    PersonRole::CoverArtist => 5,
    PersonRole::Editor => 6,
    PersonRole::Translator => 7,
]);
byte_codes!(display, LibraryDisplay, [
    LibraryDisplay::Grid => 0,
    LibraryDisplay::Compact => 1,
    LibraryDisplay::Covers => 2,
    LibraryDisplay::List => 3,
]);
byte_codes!(grouping, LibraryGrouping, [
    LibraryGrouping::None => 0,
    LibraryGrouping::Category => 1,
    LibraryGrouping::Folder => 2,
    LibraryGrouping::Creator => 3,
]);
byte_codes!(order, SeriesOrder, [
    SeriesOrder::Title => 0,
    SeriesOrder::DateAdded => 1,
    SeriesOrder::LastRead => 2,
    SeriesOrder::LastUpdated => 3,
    SeriesOrder::UnreadCount => 4,
    SeriesOrder::TimeLeft => 5,
]);
byte_codes!(direction, SortDirection, [
    SortDirection::Ascending => 0,
    SortDirection::Descending => 1,
]);
byte_codes!(inclusion, Inclusion, [
    Inclusion::Any => 0,
    Inclusion::Only => 1,
    Inclusion::Hide => 2,
]);
byte_codes!(treatment, AdultTreatment, [
    AdultTreatment::Show => 0,
    AdultTreatment::Blur => 1,
    AdultTreatment::Hide => 2,
]);
byte_codes!(folder, FolderKind, [
    FolderKind::Home => 0,
    FolderKind::Linked => 1,
]);
