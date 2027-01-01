import { commands, type IpcErrorCode } from "#lib/ipc/bindings.ts";
import { webviewUndecodableFormats } from "#lib/reader/format-probe.ts";
import {
  type BookId,
  bookIdIn,
  type BookProblem,
  type BookShown,
} from "#lib/reader/opened-book.ts";
import { openBookAfterNoteWrites } from "#lib/reader/bookmark-note-writes.ts";

import type { PageLoad } from "./$types";

const MISSING: BookProblem = "missing";
const UNREADABLE: BookProblem = "unreadable";
const FAILED: BookProblem = "failed";
const NOT_CONNECTED: BookProblem = "notConnected";
const UNSUPPORTED = "unsupported";

const SHOWN_ON_FAILURE = {
  bookNotFound: MISSING,
  bookUnreadable: UNREADABLE,
  bookTookTooLong: FAILED,
  bookNotConnected: NOT_CONNECTED,
  bookTypeUnsupported: UNSUPPORTED,
  fileTypeRead: FAILED,
  folderPickerUnavailable: FAILED,
  folderChooserMissing: FAILED,
  folderUnreadable: FAILED,
  folderNotFound: FAILED,
  folderAlreadyInLibrary: FAILED,
  homeFolderKept: FAILED,
  homeFolderDriveUnfit: FAILED,
  clipboardUnavailable: FAILED,
  browserUnavailable: FAILED,
  fileManagerUnavailable: FAILED,
  systemSettingsUnavailable: FAILED,
  defaultViewerUnavailable: FAILED,
  noCrashReport: FAILED,
  crashReportUnavailable: FAILED,
  developmentBuildOnly: FAILED,
  seriesNotFound: FAILED,
  searchTooLong: FAILED,
  cursorForAnotherList: FAILED,
  nameTooLong: FAILED,
  nameEmpty: FAILED,
  textTooLong: FAILED,
  bookmarksNotKept: FAILED,
  bookmarkNoteContainsNul: FAILED,
  bookmarkNotesUnavailable: FAILED,
  bookmarkNotePageOutOfRange: FAILED,
  bookmarkChangeUnavailable: FAILED,
  labelsNotKept: FAILED,
  detailsNotKept: FAILED,
  detailSubmissionUnavailable: FAILED,
  coverPageGone: FAILED,
  coverPageUnsupported: FAILED,
  pickedPictureGone: FAILED,
  coverPickerUnavailable: FAILED,
  tagsChanged: FAILED,
  reportNotSaved: FAILED,
  relayUnreachable: FAILED,
  relayRateLimited: FAILED,
  relayBusy: FAILED,
  replyAddressInvalid: FAILED,
  reportRefused: FAILED,
  appLockUnavailable: FAILED,
  updateCheckUnavailable: FAILED,
  backupsUnavailable: FAILED,
  internal: FAILED,
} satisfies Record<IpcErrorCode, BookProblem | typeof UNSUPPORTED>;

async function placeOf(id: BookId) {
  const place = await commands.bookPlace(id);
  return place.status === "ok" ? place.data : null;
}

async function fileOf(id: BookId) {
  const file = await commands.bookFile(id);
  return file.status === "ok" ? file.data : null;
}

async function shownOnFailure(
  id: BookId,
  code: IpcErrorCode,
): Promise<BookShown> {
  const kind = SHOWN_ON_FAILURE[code];
  if (kind === UNSUPPORTED) {
    const [place, file] = await Promise.all([placeOf(id), fileOf(id)]);
    return { kind, place, file };
  }
  return { kind, place: await placeOf(id) };
}

export const load: PageLoad = ({ params }) => {
  const id = bookIdIn(params.book);
  return {
    open: async (signal: AbortSignal): Promise<BookShown> => {
      if (id === undefined) {
        return { kind: MISSING, place: null };
      }
      const undecodable = await webviewUndecodableFormats();
      signal.throwIfAborted();
      const opened = await openBookAfterNoteWrites(id, undecodable, signal);
      if (opened.status === "ok") {
        return { kind: "found", book: opened.data };
      }
      signal.throwIfAborted();
      return shownOnFailure(id, opened.error.code);
    },
  };
};
