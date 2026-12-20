import {
  type BookPlace,
  commands,
  type LibraryFolder,
  type Platform,
} from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";
import {
  MAY_LAPSE,
  noticeFailure,
  noticeIfFailed,
} from "#lib/notices/notice-failure.ts";
import { m } from "#lib/paraglide/messages.js";
import { leavingToShow } from "#lib/page/own-excursions.ts";

const SHOW_FILE = {
  ios: m.show_in_files,
  android: m.reader_show_file,
  macos: m.show_in_finder,
  windows: m.show_in_file_explorer,
  linux: m.reader_show_in_folder,
} satisfies Record<Platform, () => string>;

const SHOW_FOLDER = {
  ios: m.show_in_files,
  android: m.series_show_the_folder,
  macos: m.show_in_finder,
  windows: m.show_in_file_explorer,
  linux: m.series_show_in_folder,
} satisfies Record<Platform, () => string>;

const SHOWS_LIBRARY_FOLDERS = {
  ios: false,
  android: true,
  macos: true,
  windows: true,
  linux: true,
} satisfies Record<Platform, boolean>;

const OPENED_FROM = {
  ios: m.reader_opened_from_files,
  android: m.reader_opened_from_file_manager,
  macos: m.reader_opened_from_finder,
  windows: m.reader_opened_from_file_explorer,
  linux: m.reader_opened_from_file_manager,
} satisfies Record<Platform, () => string>;

export function showFileLabel(platform: Platform): string {
  return SHOW_FILE[platform]();
}

export function showFolderLabel(platform: Platform): string {
  return SHOW_FOLDER[platform]();
}

export function showsLibraryFolders(platform: Platform): boolean {
  return SHOWS_LIBRARY_FOLDERS[platform];
}

export async function showLibraryFolder(
  folder: Pick<LibraryFolder, "id" | "name">,
  notices: Pick<Notices, "show">,
): Promise<void> {
  const shown = await leavingToShow(
    commands.showLibraryFolderInFileManager,
    (_shown, id) => id,
  )(folder.id);
  noticeIfFailed(
    notices,
    shown,
    m.library_show_folder_failed({ name: folder.name }),
    MAY_LAPSE,
  );
}

export function folderShown(
  shown: Awaited<ReturnType<typeof commands.showSeriesInFolder>>,
): LibraryFolder["id"] | null {
  return shown.status === "ok" ? shown.data : null;
}

export function openedFromLabel(platform: Platform): string {
  return OPENED_FROM[platform]();
}

export function sayNotShown(notices: Pick<Notices, "show">): void {
  noticeFailure(notices, m.show_file_failed(), MAY_LAPSE);
}

function sayIfNotShown(
  shown: Awaited<ReturnType<typeof commands.showBookInFolder>>,
  notices: Pick<Notices, "show">,
): void {
  noticeIfFailed(notices, shown, m.show_file_failed(), MAY_LAPSE);
}

export function showBookFile(
  book: BookPlace["id"],
  notices: Pick<Notices, "show">,
): void {
  void leavingToShow(
    commands.showBookInFolder,
    folderShown,
  )(book).then((shown) => {
    sayIfNotShown(shown, notices);
  });
}

export function showSeriesFolder(
  series: BookPlace["series"],
  notices: Pick<Notices, "show">,
): void {
  void leavingToShow(
    commands.showSeriesInFolder,
    folderShown,
  )(series).then((shown) => {
    sayIfNotShown(shown, notices);
  });
}

export function libraryBookFileShower(
  book: Pick<BookPlace, "id" | "isInLibrary"> | null,
  notices: Pick<Notices, "show">,
): (() => void) | undefined {
  if (book === null || !book.isInLibrary) {
    return undefined;
  }
  return () => {
    showBookFile(book.id, notices);
  };
}
