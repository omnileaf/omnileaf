import { expect, test, vi } from "vitest";

import { commands, type LibraryFolder } from "#lib/ipc/bindings.ts";
import { noticeFailure } from "#lib/notices/notice-failure.ts";
import { Notices, UNDO_WINDOW_MS } from "#lib/notices/notices.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";

import { ownExcursions } from "./own-excursions";
import {
  libraryBookFileShower,
  openedFromLabel,
  sayNotShown,
  showFileLabel,
  showBookFile,
  showFolderLabel,
  showLibraryFolder,
  showSeriesFolder,
  showsLibraryFolders,
} from "./show-file";

test("names showing a book's file in each platform's own words", () => {
  const labels = (["ios", "android", "macos", "windows", "linux"] as const).map(
    showFileLabel,
  );

  expect(labels).toEqual([
    "Show in Files",
    "Show the file",
    "Show in Finder",
    "Show in File Explorer",
    "Show in folder",
  ]);
});

test("names showing a series' folder as the series page's menu says it", () => {
  const labels = (["ios", "android", "macos", "windows", "linux"] as const).map(
    showFolderLabel,
  );

  expect(labels).toEqual([
    "Show in Files",
    "Show the folder",
    "Show in Finder",
    "Show in File Explorer",
    "Show in folder",
  ]);
});

test("names where a book opened from, in each platform's own words", () => {
  const labels = (["ios", "android", "macos", "windows", "linux"] as const).map(
    openedFromLabel,
  );

  expect(labels).toEqual([
    "Opened from Files",
    "Opened from your file manager",
    "Opened from Finder",
    "Opened from File Explorer",
    "Opened from your file manager",
  ]);
});

function sampleBook() {
  const id = bookIdIn("0190a3e4-0000-8000-8000-0000000000b6");
  if (id === undefined) {
    throw new Error("the sample id has no id's shape");
  }
  return id;
}

test.each([
  ["no book at all", null],
  [
    "a file opened from outside the library",
    { id: sampleBook(), isInLibrary: false },
  ],
] as const)("offers no way to show %s", (_name, book) => {
  expect(libraryBookFileShower(book, noticeBoard())).toBeUndefined();
});

test("offers a way to show a library book's file", () => {
  expect(
    libraryBookFileShower(
      { id: sampleBook(), isInLibrary: true },
      noticeBoard(),
    ),
  ).toBeTypeOf("function");
});

function noticeBoard() {
  return { show: vi.fn() } satisfies Pick<Notices, "show">;
}

test("tells the reader when the file's folder could not be opened, without reporting it", async () => {
  const notices = noticeBoard();
  vi.spyOn(commands, "showBookInFolder").mockResolvedValue({
    status: "error",
    error: { code: "fileManagerUnavailable", message: "no file manager" },
  });
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);

  showBookFile(sampleBook(), notices);

  await vi.waitFor(() => {
    expect(notices.show).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: "warning",
        title: "Couldn’t open the folder. Try again.",
      }),
    );
  });
  expect(reported).not.toHaveBeenCalled();
});

test("shows no notice when the file's folder opened", async () => {
  const notices = noticeBoard();
  const shown = vi
    .spyOn(commands, "showBookInFolder")
    .mockResolvedValue({ status: "ok", data: null });

  showBookFile(sampleBook(), notices);

  await vi.waitFor(() => {
    expect(shown).toHaveBeenCalledOnce();
  });
  expect(notices.show).not.toHaveBeenCalled();
});

const OLD_COMICS = {
  id: "3" as LibraryFolder["id"],
  name: "Old comics",
};

test("shows a library folder in the file manager everywhere but iPhone and iPad", () => {
  const shows = (["ios", "android", "macos", "windows", "linux"] as const).map(
    showsLibraryFolders,
  );

  expect(shows).toEqual([false, true, true, true, true]);
});

test("asks to show the library folder it was handed", async () => {
  const shown = vi
    .spyOn(commands, "showLibraryFolderInFileManager")
    .mockResolvedValue({ status: "ok", data: null });
  const notices = noticeBoard();

  await showLibraryFolder(OLD_COMICS, notices);

  expect(shown).toHaveBeenCalledWith("3");
  expect(notices.show).not.toHaveBeenCalled();
});

test("says by name that a library folder could not be opened, without reporting it", async () => {
  vi.spyOn(commands, "showLibraryFolderInFileManager").mockResolvedValue({
    status: "error",
    error: { code: "fileManagerUnavailable", message: "no such folder" },
  });
  const reported = vi.spyOn(window, "reportError").mockReturnValue(undefined);
  const notices = noticeBoard();

  await showLibraryFolder(OLD_COMICS, notices);

  expect(notices.show).toHaveBeenCalledWith(
    expect.objectContaining({
      tone: "warning",
      title:
        "Couldn’t open Old comics. It may have moved, or its drive isn’t connected.",
    }),
  );
  expect(reported).not.toHaveBeenCalled();
});

test("lets the warning that a folder couldn't be opened lapse, as the tap can be repeated", () => {
  const notices = noticeBoard();

  sayNotShown(notices);

  expect(notices.show).toHaveBeenCalledWith(
    expect.objectContaining({ tone: "warning", mayLapse: true }),
  );
});

test("on Android lets the library folder warning lapse and keeps the next warning", async ({
  onTestFinished,
}) => {
  const root = document.documentElement;
  root.dataset.platform = "android";
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const failed = vi
    .spyOn(commands, "showLibraryFolderInFileManager")
    .mockResolvedValue({
      status: "error",
      error: { code: "fileManagerUnavailable", message: "no such folder" },
    });
  const notices = new Notices();
  onTestFinished(() => {
    notices.clearForScreenshotMode();
    failed.mockRestore();
    vi.useRealTimers();
    delete root.dataset.platform;
  });

  await showLibraryFolder(OLD_COMICS, notices);
  const folderWarning = notices.onScreen[0];
  expect(folderWarning?.politeness).toBe("assertive");
  noticeFailure(notices, "Couldn’t move the folder.");

  vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
  expect(notices.onScreen).toEqual([folderWarning]);
  vi.advanceTimersByTime(1);
  expect(notices.onScreen).toHaveLength(1);
  expect(notices.onScreen[0]).not.toBe(folderWarning);
  const moveWarning = notices.onScreen[0];
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  expect(notices.onScreen).toEqual([moveWarning]);
});

const FOLDER = "7" as LibraryFolder["id"];

async function folderRescannedOnReturn(
  show: () => void | Promise<void>,
): Promise<unknown[]> {
  ownExcursions.hidden();
  ownExcursions.returned();
  await show();
  await new Promise((settled) => setTimeout(settled, 0));
  ownExcursions.hidden();
  return [...(ownExcursions.returned()?.folders.keys() ?? [])];
}

test("marks the folder a series' Show the folder opened for a rescan on the way back", async () => {
  vi.spyOn(commands, "showSeriesInFolder").mockResolvedValue({
    status: "ok",
    data: FOLDER,
  });
  vi.spyOn(commands, "showBookInFolder").mockResolvedValue({
    status: "ok",
    data: null,
  });
  vi.spyOn(commands, "showLibraryFolderInFileManager").mockResolvedValue({
    status: "ok",
    data: null,
  });

  const rescanned = await folderRescannedOnReturn(() => {
    showSeriesFolder(
      "s" as Parameters<typeof showSeriesFolder>[0],
      new Notices(),
    );
  });

  expect(rescanned).toEqual([FOLDER]);
});

test("marks the folder holding a book whose file Show the file opened for a rescan on the way back", async () => {
  vi.spyOn(commands, "showSeriesInFolder").mockResolvedValue({
    status: "ok",
    data: null,
  });
  vi.spyOn(commands, "showBookInFolder").mockResolvedValue({
    status: "ok",
    data: FOLDER,
  });
  vi.spyOn(commands, "showLibraryFolderInFileManager").mockResolvedValue({
    status: "ok",
    data: null,
  });

  const rescanned = await folderRescannedOnReturn(() => {
    showBookFile("b" as Parameters<typeof showBookFile>[0], new Notices());
  });

  expect(rescanned).toEqual([FOLDER]);
});

test("marks a library folder Show the folder opened for a rescan on the way back", async () => {
  vi.spyOn(commands, "showSeriesInFolder").mockResolvedValue({
    status: "ok",
    data: null,
  });
  vi.spyOn(commands, "showBookInFolder").mockResolvedValue({
    status: "ok",
    data: null,
  });
  vi.spyOn(commands, "showLibraryFolderInFileManager").mockResolvedValue({
    status: "ok",
    data: null,
  });

  const rescanned = await folderRescannedOnReturn(() => {
    void showLibraryFolder(
      { id: FOLDER, name: "Sample Comics" },
      new Notices(),
    );
  });

  expect(rescanned).toEqual([FOLDER]);
});
