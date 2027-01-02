use std::error::Error;

use omnileaf_engine::{
    CrashReportError, DropError, HomeFolderError, LibraryError, NameLimit, OpenBookError,
    OpenFileError, SeriesCoverError, describe_error, has_timed_out,
};
use serde::Serialize;
use specta::Type;

use crate::report_relay::{RelayError, is_passing_failure};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub(crate) enum IpcErrorCode {
    #[expect(
        dead_code,
        reason = "the interface keeps its notice for this code until it stops showing it"
    )]
    FolderPickerUnavailable,
    #[cfg_attr(
        not(any(target_os = "linux", test)),
        expect(dead_code, reason = "only Linux desktops can lack a folder chooser")
    )]
    FolderChooserMissing,
    FolderUnreadable,
    FolderNotFound,
    FolderAlreadyInLibrary,
    HomeFolderKept,
    HomeFolderDriveUnfit,
    ClipboardUnavailable,
    BrowserUnavailable,
    FileManagerUnavailable,
    SystemSettingsUnavailable,
    DefaultViewerUnavailable,
    NoCrashReport,
    CrashReportUnavailable,
    #[cfg_attr(
        not(debug_assertions),
        expect(dead_code, reason = "only development builds offer crash tests")
    )]
    DevelopmentBuildOnly,
    SeriesNotFound,
    DetailSubmissionUnavailable,
    CoverPageGone,
    /// The page is a GIF, BMP or AVIF picture, which the reader shows and no cover can be drawn from.
    CoverPageUnsupported,
    PickedPictureGone,
    /// No picture can be picked for a cover on this platform yet.
    #[cfg_attr(
        not(target_os = "ios"),
        expect(dead_code, reason = "only iOS offers no picker for a cover yet")
    )]
    CoverPickerUnavailable,
    TagsChanged,
    SearchTooLong,
    CursorForAnotherList,
    NameTooLong,
    NameEmpty,
    TextTooLong,
    BookNotFound,
    BookUnreadable,
    BookTookTooLong,
    BookNotConnected,
    BookTypeUnsupported,
    FileTypeRead,
    #[expect(
        dead_code,
        reason = "the interface keeps its notice for this code until it stops showing it"
    )]
    BookmarksNotKept,
    #[expect(
        dead_code,
        reason = "the interface keeps its notice for this code until it stops showing it"
    )]
    LabelsNotKept,
    #[expect(
        dead_code,
        reason = "the interface keeps its notice for this code until it stops showing it"
    )]
    DetailsNotKept,
    ReportNotSaved,
    RelayUnreachable,
    RelayRateLimited,
    RelayBusy,
    ReplyAddressInvalid,
    ReportRefused,
    #[cfg_attr(
        target_os = "android",
        expect(dead_code, reason = "Android has an app lock")
    )]
    AppLockUnavailable,
    UpdateCheckUnavailable,
    /// The Backups screens' commands are not offered on this platform yet, or Android's side of them could not be reached.
    BackupsUnavailable,
    Internal,
    BookmarkNoteContainsNul,
    BookmarkNotesUnavailable,
    BookmarkNotePageOutOfRange,
    BookmarkChangeUnavailable,
}

#[derive(Debug, PartialEq, Eq, Serialize, Type)]
pub(crate) struct IpcError {
    code: IpcErrorCode,
    message: &'static str,
}

const TOOK_TOO_LONG: (IpcErrorCode, &str) = (
    IpcErrorCode::BookTookTooLong,
    "the book's file took too long to come",
);

impl IpcError {
    #[cfg(any(target_os = "linux", test))]
    pub(crate) fn folder_chooser_missing() -> Self {
        Self {
            code: IpcErrorCode::FolderChooserMissing,
            message: "no desktop portal or zenity can show a folder chooser",
        }
    }

    #[cfg(any(target_os = "android", test))]
    pub(crate) fn document_unreadable(error: &(dyn Error + 'static)) -> Self {
        tracing::warn!(error = %describe_error(error), "read a document handed to the app");
        let (code, message) = if has_timed_out(error) {
            TOOK_TOO_LONG
        } else {
            (
                IpcErrorCode::BookUnreadable,
                "the document could not be read",
            )
        };
        Self { code, message }
    }

    pub(crate) fn clipboard_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "copy the version details");
        Self {
            code: IpcErrorCode::ClipboardUnavailable,
            message: "the clipboard could not be written",
        }
    }

    pub(crate) fn browser_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "open a project page in the browser");
        Self {
            code: IpcErrorCode::BrowserUnavailable,
            message: "the browser could not be opened",
        }
    }

    pub(crate) fn file_manager_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "show a file or folder in the file manager");
        Self {
            code: IpcErrorCode::FileManagerUnavailable,
            message: "the file manager could not be opened",
        }
    }

    pub(crate) fn report_not_saved(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "save a problem report");
        Self {
            code: IpcErrorCode::ReportNotSaved,
            message: "the problem report could not be saved",
        }
    }

    pub(crate) fn system_settings_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "open the system's settings");
        Self {
            code: IpcErrorCode::SystemSettingsUnavailable,
            message: "the system's settings could not be opened",
        }
    }

    pub(crate) fn default_viewer_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "change the default app for comic files");
        Self {
            code: IpcErrorCode::DefaultViewerUnavailable,
            message: "the default app for comic files could not be changed",
        }
    }

    pub(crate) fn no_crash_report() -> Self {
        Self {
            code: IpcErrorCode::NoCrashReport,
            message: "no crash report is waiting for a decision",
        }
    }

    #[cfg(debug_assertions)]
    pub(crate) fn development_build_only() -> Self {
        Self {
            code: IpcErrorCode::DevelopmentBuildOnly,
            message: "only development builds can crash on purpose",
        }
    }

    pub(crate) fn reply_address_invalid() -> Self {
        Self {
            code: IpcErrorCode::ReplyAddressInvalid,
            message: "the email address for a reply isn't valid",
        }
    }

    #[cfg(not(target_os = "android"))]
    pub(crate) fn app_lock_unavailable() -> Self {
        Self {
            code: IpcErrorCode::AppLockUnavailable,
            message: "the app lock isn't offered here",
        }
    }

    #[cfg(target_os = "ios")]
    pub(crate) const fn cover_picker_unavailable() -> Self {
        Self {
            code: IpcErrorCode::CoverPickerUnavailable,
            message: "no picture can be picked for a cover here yet",
        }
    }

    #[cfg(not(target_os = "android"))]
    pub(crate) const fn backups_unavailable() -> Self {
        Self {
            code: IpcErrorCode::BackupsUnavailable,
            message: "backups aren't offered here yet",
        }
    }

    #[cfg(target_os = "android")]
    pub(crate) fn backups_unavailable_after(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "reach Android's side of backups");
        Self {
            code: IpcErrorCode::BackupsUnavailable,
            message: "Android's side of backups could not be reached",
        }
    }

    pub(crate) fn update_check_unavailable() -> Self {
        Self {
            code: IpcErrorCode::UpdateCheckUnavailable,
            message: "this build doesn't check for updates",
        }
    }

    #[cfg(any(target_os = "android", test))]
    pub(crate) fn update_status_unavailable(error: &dyn Error) -> Self {
        tracing::warn!(error = %describe_error(error), "read the update status to open its release page");
        Self {
            code: IpcErrorCode::UpdateCheckUnavailable,
            message: "the update status could not be read",
        }
    }

    const fn name_limit(limit: NameLimit) -> Self {
        let (code, message) = match limit {
            NameLimit::NameTooLong => (IpcErrorCode::NameTooLong, "that name is too long"),
            NameLimit::NameEmpty => (
                IpcErrorCode::NameEmpty,
                "that name holds nothing but spaces and control characters",
            ),
            NameLimit::TextTooLong => (IpcErrorCode::TextTooLong, "that text is too long"),
        };
        Self { code, message }
    }

    pub(crate) fn internal(error: &dyn Error) -> Self {
        tracing::error!(error = %describe_error(error), "command failed");
        Self {
            code: IpcErrorCode::Internal,
            message: "something went wrong inside the app",
        }
    }
}

impl From<LibraryError> for IpcError {
    fn from(error: LibraryError) -> Self {
        if let Some(limit) = error.name_limit() {
            tracing::warn!(error = %describe_error(&error), "library command refused");
            return Self::name_limit(limit);
        }
        let (code, message) = match error {
            LibraryError::FolderUnreadable { .. }
            | LibraryError::FolderFellSilent { .. }
            | LibraryError::FolderReadsRefused { .. } => (
                IpcErrorCode::FolderUnreadable,
                "the folder could not be read",
            ),
            LibraryError::FolderNotFound { .. } => (
                IpcErrorCode::FolderNotFound,
                "that folder isn't in the library",
            ),
            LibraryError::FolderAlreadyInLibrary { .. }
            | LibraryError::AndroidImportAlreadyQueued => (
                IpcErrorCode::FolderAlreadyInLibrary,
                "the library already reads that folder",
            ),
            LibraryError::HomeFolderKept { .. } => (
                IpcErrorCode::HomeFolderKept,
                "the home folder stays in the library",
            ),
            LibraryError::SeriesNotFound { .. } => (
                IpcErrorCode::SeriesNotFound,
                "that series isn't in the library",
            ),
            LibraryError::DetailSubmissionUnavailable => (
                IpcErrorCode::DetailSubmissionUnavailable,
                "that details submission is no longer available",
            ),
            LibraryError::CoverPageGone => (
                IpcErrorCode::CoverPageGone,
                "that page has changed since it was listed",
            ),
            LibraryError::TagsChanged { .. } => (
                IpcErrorCode::TagsChanged,
                "the series' tags changed since they were read",
            ),
            LibraryError::BookmarkNoteContainsNul => (
                IpcErrorCode::BookmarkNoteContainsNul,
                "a bookmark note cannot contain NUL characters",
            ),
            LibraryError::BookmarkNotePageOutOfRange => (
                IpcErrorCode::BookmarkNotePageOutOfRange,
                "that page is outside the range for bookmark notes",
            ),
            LibraryError::BookmarkChangeUnavailable => (
                IpcErrorCode::BookmarkChangeUnavailable,
                "that bookmark change is no longer available",
            ),
            LibraryError::BookmarkNotesUnavailable => (
                IpcErrorCode::BookmarkNotesUnavailable,
                "bookmark notes are hidden in Screenshot mode",
            ),
            LibraryError::BookNotFound { .. } => {
                (IpcErrorCode::BookNotFound, "that book isn't in the library")
            }
            LibraryError::FileTypeRead { .. } | LibraryError::ReadTypeKept { .. } => (
                IpcErrorCode::FileTypeRead,
                "the library reads files of that type, so it keeps them",
            ),
            LibraryError::SearchTooLong { .. } => (
                IpcErrorCode::SearchTooLong,
                "the search is longer than a search reads",
            ),
            LibraryError::CursorForAnotherList => (
                IpcErrorCode::CursorForAnotherList,
                "that page cursor belongs to another list",
            ),
            LibraryError::CreateFolder { .. }
            | LibraryError::Database(_)
            | LibraryError::StoredView(_)
            | LibraryError::Interrupted(_)
            | LibraryError::AndroidImportCancelled
            | LibraryError::ReadingStopped => return Self::internal(&error),
        };
        tracing::warn!(error = %describe_error(&error), "library command refused");
        Self { code, message }
    }
}

impl From<SeriesCoverError> for IpcError {
    fn from(error: SeriesCoverError) -> Self {
        let (code, message) = match error {
            SeriesCoverError::PictureGone => (
                IpcErrorCode::PickedPictureGone,
                "the picked picture is no longer held",
            ),
            SeriesCoverError::PageKindUnsupported { .. } => (
                IpcErrorCode::CoverPageUnsupported,
                "no cover can be drawn from that kind of page",
            ),
            SeriesCoverError::OutOfReach => (
                IpcErrorCode::BookNotConnected,
                "the book's folder or drive isn't there",
            ),
            SeriesCoverError::Page(ref source) if has_timed_out(source) => TOOK_TOO_LONG,
            SeriesCoverError::Page(_) | SeriesCoverError::Draw(_) => {
                (IpcErrorCode::BookUnreadable, "the page could not be read")
            }
            SeriesCoverError::Library(error) => return error.into(),
            SeriesCoverError::CoversClosed
            | SeriesCoverError::PictureTooLarge { .. }
            | SeriesCoverError::PictureUnread(_)
            | SeriesCoverError::Randomness(_)
            | SeriesCoverError::Placement(_)
            | SeriesCoverError::Lane(_)
            | SeriesCoverError::Interrupted(_) => return Self::internal(&error),
        };
        tracing::warn!(error = %describe_error(&error), "changing a cover refused");
        Self { code, message }
    }
}

impl From<HomeFolderError> for IpcError {
    fn from(error: HomeFolderError) -> Self {
        match error {
            HomeFolderError::Library(error) => error.into(),
            HomeFolderError::DriveUnfit { .. } => {
                tracing::warn!(error = %describe_error(&error), "refuse a home folder");
                Self {
                    code: IpcErrorCode::HomeFolderDriveUnfit,
                    message: "no library opens on that folder's drive",
                }
            }
            HomeFolderError::Unreadable { .. }
            | HomeFolderError::Malformed { .. }
            | HomeFolderError::Unsaved { .. }
            | HomeFolderError::Unstorable { .. }
            | HomeFolderError::LibraryMissing { .. }
            | HomeFolderError::NoLibraryThere { .. }
            | HomeFolderError::LibraryThere { .. }
            | HomeFolderError::OverlapsHome { .. }
            | HomeFolderError::Unmoved { .. }
            | HomeFolderError::Interrupted(_) => Self::internal(&error),
        }
    }
}

impl From<CrashReportError> for IpcError {
    fn from(error: CrashReportError) -> Self {
        tracing::warn!(error = %describe_error(&error), "handle a crash report");
        Self {
            code: IpcErrorCode::CrashReportUnavailable,
            message: "the crash report could not be read or removed",
        }
    }
}

impl From<DropError> for IpcError {
    fn from(error: DropError) -> Self {
        match error {
            DropError::NothingToUse => {
                tracing::warn!(error = %describe_error(&error), "a drop held nothing to use");
                Self {
                    code: IpcErrorCode::BookTypeUnsupported,
                    message: "nothing dropped is a comic file or a folder",
                }
            }
            DropError::Open(error) => error.into(),
            DropError::Library(error) => error.into(),
            DropError::Copy { .. } => Self::internal(&error),
        }
    }
}

impl From<OpenFileError> for IpcError {
    fn from(error: OpenFileError) -> Self {
        let (code, message) = match error {
            OpenFileError::Unreadable { ref source, .. } if has_timed_out(source.as_ref()) => {
                TOOK_TOO_LONG
            }
            OpenFileError::Unreadable { .. } => (
                IpcErrorCode::BookUnreadable,
                "the file could not be read as a book",
            ),
            OpenFileError::UnsupportedType { .. } => (
                IpcErrorCode::BookTypeUnsupported,
                "the file is of a type this app can't read",
            ),
            OpenFileError::Library(error) => return error.into(),
        };
        tracing::warn!(error = %describe_error(&error), "opening a file refused");
        Self { code, message }
    }
}

impl From<OpenBookError> for IpcError {
    fn from(error: OpenBookError) -> Self {
        let (code, message) = match error {
            OpenBookError::BookNotFound { .. } => {
                (IpcErrorCode::BookNotFound, "that book isn't in the library")
            }
            OpenBookError::NotConnected { .. } => (
                IpcErrorCode::BookNotConnected,
                "the book's folder or drive isn't there",
            ),
            OpenBookError::Unreadable { ref source, .. } if has_timed_out(source) => TOOK_TOO_LONG,
            OpenBookError::Unreadable { .. } | OpenBookError::FolderClosed { .. } => (
                IpcErrorCode::BookUnreadable,
                "the book's file could not be read",
            ),
            OpenBookError::UnsupportedType { .. } => (
                IpcErrorCode::BookTypeUnsupported,
                "the book's file is of a type this app can't read",
            ),
            OpenBookError::Library(error) => return error.into(),
            OpenBookError::Lane(_) => return Self::internal(&error),
        };
        tracing::warn!(error = %describe_error(&error), "opening a book refused");
        Self { code, message }
    }
}

impl IpcError {
    pub(crate) fn from_relay(error: &RelayError, attempted: &'static str) -> Self {
        let (code, message) = match error {
            RelayError::Unreachable(_) => (
                IpcErrorCode::RelayUnreachable,
                "the report could not reach Omnileaf",
            ),
            RelayError::Failed { status } if is_passing_failure(*status) => (
                IpcErrorCode::RelayUnreachable,
                "the report could not reach Omnileaf",
            ),
            RelayError::RateLimited => (
                IpcErrorCode::RelayRateLimited,
                "too many reports were sent from this network",
            ),
            RelayError::Busy
            | RelayError::Failed { .. }
            | RelayError::TooHard { .. }
            | RelayError::OutOfTime => (
                IpcErrorCode::RelayBusy,
                "Omnileaf is taking no more reports for now",
            ),
            RelayError::ReplyAddressInvalid => return Self::reply_address_invalid(),
            RelayError::Refused { .. } => {
                (IpcErrorCode::ReportRefused, "Omnileaf refused the report")
            }
            RelayError::UnexpectedAnswer { .. }
            | RelayError::Solver(_)
            | RelayError::Address { .. }
            | RelayError::Tls(_)
            | RelayError::NotStarted
            | RelayError::CodeTooShort => return Self::internal(error),
        };
        tracing::warn!(error = %describe_error(error), attempted, "problem report relay refused");
        Self { code, message }
    }
}

#[cfg(test)]
mod tests {
    use std::{io, path::PathBuf};

    use omnileaf_engine::{BookId, FileType, FolderId, LaneStopped, PageFormat, SeriesId};
    use omnileaf_formats::{FormatError, UnsupportedArchive};

    use super::*;

    fn code_for(error: LibraryError) -> IpcErrorCode {
        IpcError::from(error).code
    }

    #[test]
    fn tells_the_interface_which_library_failure_it_met() {
        let unreadable = LibraryError::FolderUnreadable {
            path: PathBuf::from("/media/Sample Library"),
            source: io::Error::from(io::ErrorKind::PermissionDenied),
        };
        let id: FolderId = "7".parse().unwrap();

        let codes = [
            code_for(unreadable),
            code_for(LibraryError::FolderNotFound { id }),
            code_for(LibraryError::HomeFolderKept { id }),
            code_for(LibraryError::SeriesNotFound {
                id: SeriesId::try_from("0190a3e4-0000-8000-8000-000000000001".to_owned()).unwrap(),
            }),
            code_for(LibraryError::SearchTooLong {
                chars: 201,
                max: 200,
            }),
            code_for(LibraryError::from(omnileaf_db::Error::CursorForAnotherList)),
            code_for(LibraryError::from(omnileaf_db::Error::TagsChanged {
                series: "0190a3e4-0000-8000-8000-000000000001".parse().unwrap(),
            })),
            code_for(LibraryError::from(omnileaf_db::Error::NameTooLong)),
            code_for(LibraryError::from(omnileaf_db::Error::NameEmpty)),
            code_for(LibraryError::from(omnileaf_db::Error::TextTooLong)),
            code_for(LibraryError::CreateFolder {
                path: PathBuf::from("/data/Omnileaf"),
                source: io::Error::from(io::ErrorKind::StorageFull),
            }),
        ];

        assert_eq!(
            codes,
            [
                IpcErrorCode::FolderUnreadable,
                IpcErrorCode::FolderNotFound,
                IpcErrorCode::HomeFolderKept,
                IpcErrorCode::SeriesNotFound,
                IpcErrorCode::SearchTooLong,
                IpcErrorCode::CursorForAnotherList,
                IpcErrorCode::TagsChanged,
                IpcErrorCode::NameTooLong,
                IpcErrorCode::NameEmpty,
                IpcErrorCode::TextTooLong,
                IpcErrorCode::Internal,
            ]
        );
    }

    #[test]
    fn tells_the_interface_why_a_cover_was_not_changed() {
        let unread = |kind: io::ErrorKind| {
            SeriesCoverError::Page(FormatError::Read {
                path: PathBuf::from("/media/Sample Library/v01.cbz"),
                source: kind.into(),
            })
        };

        let codes = [
            SeriesCoverError::Library(LibraryError::CoverPageGone),
            SeriesCoverError::PageKindUnsupported {
                format: PageFormat::Gif,
            },
            SeriesCoverError::PictureGone,
            SeriesCoverError::OutOfReach,
            unread(io::ErrorKind::TimedOut),
            unread(io::ErrorKind::NotFound),
            SeriesCoverError::PictureTooLarge { max: 1 },
        ]
        .map(|error| IpcError::from(error).code);

        assert_eq!(
            codes,
            [
                IpcErrorCode::CoverPageGone,
                IpcErrorCode::CoverPageUnsupported,
                IpcErrorCode::PickedPictureGone,
                IpcErrorCode::BookNotConnected,
                IpcErrorCode::BookTookTooLong,
                IpcErrorCode::BookUnreadable,
                IpcErrorCode::Internal,
            ]
        );
    }

    #[test]
    fn exposes_safe_bookmark_note_errors() {
        let outcomes = [
            code_for(omnileaf_db::Error::BookmarkNoteTooLong.into()),
            code_for(omnileaf_db::Error::BookmarkNoteContainsNul.into()),
            code_for(LibraryError::BookmarkNotesUnavailable),
            code_for(omnileaf_db::Error::BookmarkNotePageOutOfRange.into()),
            code_for(LibraryError::BookmarkChangeUnavailable),
        ];
        assert_eq!(
            outcomes,
            [
                IpcErrorCode::TextTooLong,
                IpcErrorCode::BookmarkNoteContainsNul,
                IpcErrorCode::BookmarkNotesUnavailable,
                IpcErrorCode::BookmarkNotePageOutOfRange,
                IpcErrorCode::BookmarkChangeUnavailable,
            ]
        );
    }

    #[test]
    fn tells_the_interface_a_chosen_home_folder_could_not_be_read() {
        let chosen = PathBuf::from("/media/Sample Library");
        let unreadable = LibraryError::FolderUnreadable {
            path: chosen.clone(),
            source: io::Error::from(io::ErrorKind::PermissionDenied),
        };

        let codes = [
            HomeFolderError::Library(unreadable),
            HomeFolderError::NoLibraryThere { path: chosen },
        ]
        .map(|error| IpcError::from(error).code);

        assert_eq!(
            codes,
            [IpcErrorCode::FolderUnreadable, IpcErrorCode::Internal]
        );
    }

    #[test]
    fn tells_the_interface_a_drive_cannot_hold_the_home_folder() {
        let chosen = PathBuf::from("/Volumes/Sample Share");
        let unfit = HomeFolderError::DriveUnfit {
            path: chosen.clone(),
            source: Box::new(omnileaf_db::Error::NoWriteAheadLog {
                path: chosen,
                mode: "delete".to_owned(),
            }),
        };

        assert_eq!(
            IpcError::from(unfit).code,
            IpcErrorCode::HomeFolderDriveUnfit
        );
    }

    #[test]
    fn tells_the_interface_why_files_like_a_book_stay_in_the_library() {
        let id = BookId::try_from("0190a3e4-0000-8000-8000-000000000002".to_owned()).unwrap();

        let codes = [
            code_for(LibraryError::BookNotFound { id }),
            code_for(LibraryError::FileTypeRead { id }),
        ];

        assert_eq!(
            codes,
            [IpcErrorCode::BookNotFound, IpcErrorCode::FileTypeRead]
        );
    }

    #[test]
    fn tells_the_interface_a_file_type_it_reads_stays_in_the_library() {
        let file_type = FileType::try_from("cbz".to_owned()).unwrap();

        let code = code_for(LibraryError::ReadTypeKept { file_type });

        assert_eq!(code, IpcErrorCode::FileTypeRead);
    }

    #[test]
    fn tells_the_interface_why_a_book_did_not_open() {
        let id = BookId::try_from("0190a3e4-0000-8000-8000-000000000002".to_owned()).unwrap();
        let series = SeriesId::try_from("0190a3e4-0000-8000-8000-000000000001".to_owned()).unwrap();
        let unreadable = OpenBookError::Unreadable {
            id,
            source: FormatError::Unsupported {
                path: PathBuf::from("/media/Sample Library/Sample Series 01 v01.cbz"),
            },
        };
        let rar = PathBuf::from("/media/Sample Library/Sample Series 01 v02.cbr");
        let unsupported = OpenBookError::UnsupportedType {
            id,
            file_type: FileType::of(&rar).unwrap(),
            source: FormatError::ArchiveNotSupportedYet {
                path: rar,
                archive: UnsupportedArchive::Rar,
            },
        };

        let codes = [
            OpenBookError::BookNotFound { id },
            unreadable,
            unsupported,
            OpenBookError::Library(LibraryError::SeriesNotFound { id: series }),
            OpenBookError::Lane(LaneStopped),
        ]
        .map(|error| IpcError::from(error).code);

        assert_eq!(
            codes,
            [
                IpcErrorCode::BookNotFound,
                IpcErrorCode::BookUnreadable,
                IpcErrorCode::BookTypeUnsupported,
                IpcErrorCode::SeriesNotFound,
                IpcErrorCode::Internal,
            ]
        );
    }

    #[test]
    fn tells_the_interface_a_book_whose_folder_is_away_isnt_connected() {
        let id = BookId::try_from("0190a3e4-0000-8000-8000-000000000002".to_owned()).unwrap();

        let error = IpcError::from(OpenBookError::NotConnected { id });

        assert_eq!(error.code, IpcErrorCode::BookNotConnected);
    }

    #[test]
    fn tells_the_interface_a_handed_document_could_not_be_read() {
        let refused = io::Error::from(io::ErrorKind::PermissionDenied);

        let error = IpcError::document_unreadable(&refused);

        assert_eq!(error.code, IpcErrorCode::BookUnreadable);
    }

    #[test]
    fn tells_the_interface_a_book_took_too_long_to_come() {
        let id = BookId::try_from("0190a3e4-0000-8000-8000-000000000002".to_owned()).unwrap();
        let path = PathBuf::from("/media/Sample Library/Sample Series 01 v01.cbz");
        let too_slow = || io::Error::from(io::ErrorKind::TimedOut);

        let codes = [
            IpcError::document_unreadable(&too_slow()),
            IpcError::from(OpenBookError::Unreadable {
                id,
                source: FormatError::Read {
                    path,
                    source: too_slow(),
                },
            }),
        ]
        .map(|error| error.code);

        assert_eq!(codes, [IpcErrorCode::BookTookTooLong; 2]);
    }

    #[test]
    fn tells_the_interface_why_a_report_was_not_sent() {
        let codes = [
            RelayError::Failed {
                status: reqwest::StatusCode::BAD_GATEWAY,
            },
            RelayError::Failed {
                status: reqwest::StatusCode::INTERNAL_SERVER_ERROR,
            },
            RelayError::RateLimited,
            RelayError::Busy,
            RelayError::TooHard { bits: 30 },
            RelayError::OutOfTime,
            RelayError::ReplyAddressInvalid,
            RelayError::Refused {
                code: omnileaf_relay_proto::ErrorCode::CodeTaken,
            },
            RelayError::UnexpectedAnswer {
                status: reqwest::StatusCode::OK,
            },
        ]
        .map(|error| IpcError::from_relay(&error, "send a problem report").code);

        assert_eq!(
            codes,
            [
                IpcErrorCode::RelayUnreachable,
                IpcErrorCode::RelayBusy,
                IpcErrorCode::RelayRateLimited,
                IpcErrorCode::RelayBusy,
                IpcErrorCode::RelayBusy,
                IpcErrorCode::RelayBusy,
                IpcErrorCode::ReplyAddressInvalid,
                IpcErrorCode::ReportRefused,
                IpcErrorCode::Internal,
            ]
        );
    }
}
