import { Channel } from "@tauri-apps/api/core";
import { TauriEvent } from "@tauri-apps/api/event";
import { afterEach, expect, test } from "vitest";

import { commands, events, type IpcError } from "./bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { installFakeIpc, removeFakeIpc } from "./fake-ipc.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";
import { seriesIdIn } from "#lib/series/series-id.ts";
import { listenForWindowDrag, type WindowDrag } from "#lib/drop/window-drag.ts";

const MISSING_SERIES: IpcError = {
  code: "seriesNotFound",
  message: "that series isn't in the library",
};

const backend: Partial<FakeBackend> = {
  appInfo: () => ({
    version: "1.2.3",
    platform: "macos",
    sourceCode: "repo.example.org/omnileaf",
    isDevelopmentBuild: true,
    windowBackdrop: "none",
    checksForUpdates: false,
  }),
  seriesOverview: () => {
    throw new CommandFailure(MISSING_SERIES);
  },
  watchOpenWith: async (onHanded) => {
    await onHanded.send("first.cbz");
    await onHanded.send("second.cbz");
    return null;
  },
};

afterEach(() => {
  removeFakeIpc(window);
});

test("answers a command from the fake backend", async () => {
  installFakeIpc(window, backend, "/sample/");

  const info = await commands.appInfo();

  expect(info.platform).toBe("macos");
});

test("turns a command failure into the binding's error result", async () => {
  installFakeIpc(window, backend, "/sample/");

  const series = seriesIdIn("5a4d1e00-0000-4000-8000-000000000004");
  if (series === undefined) {
    throw new Error("the sample id has no id's shape");
  }

  const overview = await commands.seriesOverview(series);

  expect(overview).toEqual({ status: "error", error: MISSING_SERIES });
});

test("sends a channel's messages to the page in order", async () => {
  installFakeIpc(window, backend, "/sample/");
  const heard: string[] = [];
  const handed = new Channel<string>((message) => {
    heard.push(message);
  });

  await commands.watchOpenWith(handed);

  await expect.poll(() => heard).toEqual(["first.cbz", "second.cbz"]);
});

test("delivers events the backend emits to the page's listeners", async () => {
  const ipc = installFakeIpc(window, backend, "/sample/");
  const heard: unknown[] = [];
  await events.libraryChanged.listen(() => {
    heard.push("changed");
  });

  ipc.emit("library-changed", null);

  expect(heard).toEqual(["changed"]);
});

test("points the app's protocols at the base it was given", async () => {
  installFakeIpc(window, backend, "/sample/");
  const { convertFileSrc } = await import("@tauri-apps/api/core");

  expect(convertFileSrc("cover/04", "omni")).toBe("/sample/omni/cover%2F04");
});

test("carries a drag over the window to whoever listens for it", async () => {
  const ipc = installFakeIpc(window, backend, "/sample/");
  const heard: WindowDrag[] = [];
  const stop = listenForWindowDrag(
    (drag) => heard.push(drag),
    (error) => {
      throw error instanceof Error ? error : new Error(String(error));
    },
  );
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

  ipc.emit(TauriEvent.DRAG_LEAVE, null);

  await expect.poll(() => heard).toEqual([{ kind: "leave" }]);
  stop();
});

test("carries bookmark notes only through their dedicated commands", async () => {
  const book = bookIdIn("0190a3e4-0000-8000-8000-000000000001");
  if (book === undefined) {
    throw new Error("the sample id has no id's shape");
  }
  const received: unknown[] = [];
  installFakeIpc(
    window,
    {
      bookmarkNote: (id, page) => {
        received.push([id, page]);
        return "Example";
      },
      setBookmarkNote: (id, page, text) => {
        received.push([id, page, text]);
        throw new CommandFailure({
          code: "bookmarkNoteContainsNul",
          message: "a bookmark note cannot contain NUL characters",
        });
      },
      addBookmarksUndoable: (bookmarks) => ({ added: bookmarks, undo: 14 }),
      undoBookmarkAddition: (id) => ({
        removed: id === 14 ? [{ book, pages: [3] }] : [],
      }),
      removeBookmarksUndoable: (id, pages) => {
        received.push([id, pages]);
        return { cleared: [{ book: id, pages: [3] }], undo: 12 };
      },
      clearBookmarksUndoable: (ids) => {
        received.push(ids);
        return { cleared: [{ book, pages: [3] }], undo: 13 };
      },
    },
    "/sample/",
  );

  expect(await commands.bookmarkNote(book, 3)).toEqual({
    status: "ok",
    data: "Example",
  });
  expect(await commands.setBookmarkNote(book, 3, "Invalid\0")).toEqual({
    status: "error",
    error: {
      code: "bookmarkNoteContainsNul",
      message: "a bookmark note cannot contain NUL characters",
    },
  });
  expect(await commands.removeBookmarksUndoable(book, [3, 4])).toEqual({
    status: "ok",
    data: { cleared: [{ book, pages: [3] }], undo: 12 },
  });
  expect(await commands.clearBookmarksUndoable([book])).toEqual({
    status: "ok",
    data: { cleared: [{ book, pages: [3] }], undo: 13 },
  });
  const addition = await commands.addBookmarksUndoable([{ book, pages: [3] }]);
  expect(addition).toEqual({
    status: "ok",
    data: { added: [{ book, pages: [3] }], undo: 14 },
  });
  if (addition.status !== "ok" || addition.data.undo === null) {
    throw new Error("no receipt for the added bookmark");
  }
  expect(await commands.undoBookmarkAddition(addition.data.undo)).toEqual({
    status: "ok",
    data: { removed: [{ book, pages: [3] }] },
  });
  expect(received).toEqual([
    [book, 3],
    [book, 3, "Invalid\0"],
    [book, [3, 4]],
    [book],
  ]);
});
