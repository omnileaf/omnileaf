import { FolderX, Lock, type LucideIcon, TriangleAlert } from "@lucide/svelte";

import type { IpcErrorCode } from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export interface FailureCopy {
  readonly icon: LucideIcon;
  readonly title: () => string;
  readonly body: () => string;
}

interface Failure extends FailureCopy {
  readonly retry: (() => string) | undefined;
}

export const FOLDER_UNREADABLE: FailureCopy = {
  icon: Lock,
  title: m.library_folder_unreadable_title,
  body: m.library_folder_unreadable_body,
};

export const FOLDER_CHOOSER_MISSING: FailureCopy = {
  icon: FolderX,
  title: m.library_folder_chooser_missing_title,
  body: m.library_folder_chooser_missing_body,
};

const ADDING_FAILED: Failure = {
  icon: TriangleAlert,
  title: m.library_add_folder_failed_title,
  body: m.library_add_folder_failed_body,
  retry: m.library_add_folder_try_again,
};

const FAILURES = {
  folderUnreadable: {
    ...FOLDER_UNREADABLE,
    retry: m.library_choose_another_folder,
  },
  folderPickerUnavailable: {
    icon: FolderX,
    title: m.library_folder_picker_unavailable_title,
    body: m.library_folder_picker_unavailable_body,
    retry: undefined,
  },
  folderChooserMissing: {
    ...FOLDER_CHOOSER_MISSING,
    retry: m.library_add_folder_try_again,
  },
  folderNotFound: ADDING_FAILED,
  folderAlreadyInLibrary: ADDING_FAILED,
  homeFolderKept: ADDING_FAILED,
  homeFolderDriveUnfit: ADDING_FAILED,
  clipboardUnavailable: ADDING_FAILED,
  browserUnavailable: ADDING_FAILED,
  fileManagerUnavailable: ADDING_FAILED,
  systemSettingsUnavailable: ADDING_FAILED,
  defaultViewerUnavailable: ADDING_FAILED,
  noCrashReport: ADDING_FAILED,
  crashReportUnavailable: ADDING_FAILED,
  developmentBuildOnly: ADDING_FAILED,
  seriesNotFound: ADDING_FAILED,
  searchTooLong: ADDING_FAILED,
  cursorForAnotherList: ADDING_FAILED,
  nameTooLong: ADDING_FAILED,
  nameEmpty: ADDING_FAILED,
  textTooLong: ADDING_FAILED,
  bookNotFound: ADDING_FAILED,
  bookUnreadable: ADDING_FAILED,
  bookTookTooLong: ADDING_FAILED,
  bookNotConnected: ADDING_FAILED,
  bookTypeUnsupported: ADDING_FAILED,
  fileTypeRead: ADDING_FAILED,
  bookmarksNotKept: ADDING_FAILED,
  bookmarkNoteContainsNul: ADDING_FAILED,
  bookmarkNotesUnavailable: ADDING_FAILED,
  bookmarkNotePageOutOfRange: ADDING_FAILED,
  bookmarkChangeUnavailable: ADDING_FAILED,
  labelsNotKept: ADDING_FAILED,
  detailsNotKept: ADDING_FAILED,
  detailSubmissionUnavailable: ADDING_FAILED,
  coverPageGone: ADDING_FAILED,
  coverPageUnsupported: ADDING_FAILED,
  pickedPictureGone: ADDING_FAILED,
  coverPickerUnavailable: ADDING_FAILED,
  tagsChanged: ADDING_FAILED,
  reportNotSaved: ADDING_FAILED,
  relayUnreachable: ADDING_FAILED,
  relayRateLimited: ADDING_FAILED,
  relayBusy: ADDING_FAILED,
  replyAddressInvalid: ADDING_FAILED,
  reportRefused: ADDING_FAILED,
  appLockUnavailable: ADDING_FAILED,
  updateCheckUnavailable: ADDING_FAILED,
  backupsUnavailable: ADDING_FAILED,
  internal: ADDING_FAILED,
} satisfies Record<IpcErrorCode, Failure>;

export function addFailureNotice(
  code: IpcErrorCode,
  retry: () => void,
): Notice {
  const { icon, title, body, retry: retryLabel }: Failure = FAILURES[code];
  const notice: Notice = {
    tone: "warning",
    icon,
    title: title(),
    body: body(),
  };
  return retryLabel === undefined
    ? notice
    : { ...notice, action: { label: retryLabel(), run: retry } };
}
