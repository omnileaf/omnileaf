import { afterEach, expect, test, vi } from "vitest";

import { commands } from "#lib/ipc/bindings.ts";
import { Notices, type Notice } from "#lib/notices/notices.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";
import { ReaderBookmarks } from "#lib/reader/reader-bookmarks.svelte.ts";

import { namedBook } from "./book-fixture.ts";
import { seriesBookCommands } from "./series-book-commands.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

test("bookmarks the books it is given while the page's own list still loads", async () => {
  const bookmarkPages = vi.spyOn(commands, "bookmarkPages").mockResolvedValue({
    status: "ok",
    data: null,
  });
  const shown: Notice[] = [];
  const book = namedBook("v1", {}).id;

  const outcome = await commandsShowing(shown).bookmark([book]);

  expect(outcome).toEqual({ newlyBookmarked: [book], failed: false });
  expect(bookmarkPages.mock.calls).toEqual([[book, [0], true]]);
  expect(shown).toEqual([]);
});

function commandsShowing(
  shown: Notice[],
): ReturnType<typeof seriesBookCommands> {
  return seriesBookCommands({
    bookmarks: { ...commands, offerBookmarkUndo: vi.fn() },
    listed: () => ({ kind: "loading" }),
    notices: {
      show: (notice) => shown.push(notice),
      offerUndo: vi.fn(),
      showUndoRetry: vi.fn(),
      withdraw: vi.fn(),
    },
    readAgain: () => undefined,
  });
}

test("offers Undo for a book marked unread, as that takes it off its page, and says nothing where none changed", async () => {
  const undo = Object.assign(1, { __brand: "LibraryUndoId" as const });
  const markBooksUndoable = vi
    .spyOn(commands, "markBooksUndoable")
    .mockResolvedValueOnce({ status: "ok", data: undo })
    .mockResolvedValueOnce({ status: "ok", data: null });
  const notices = new Notices(undefined, "infoBars", false);
  const offerUndo = vi.spyOn(notices, "offerUndo");
  const book = namedBook("v1", {}).id;
  const { mark } = seriesBookCommands({
    bookmarks: { ...commands, offerBookmarkUndo: vi.fn() },
    listed: () => ({ kind: "loading" }),
    notices,
    readAgain: () => undefined,
  });

  const marked = [await mark([book], "unread"), await mark([book], "unread")];

  expect(marked).toEqual([true, true]);
  expect(markBooksUndoable.mock.calls).toEqual([
    [[book], "unread"],
    [[book], "unread"],
  ]);
  expect(offerUndo.mock.calls.map(([offer]) => offer.title)).toEqual([
    "Marked 1 book unread",
  ]);
});

test("lets the warning that a bookmark wasn't kept lapse, as the tap can be repeated", async () => {
  vi.spyOn(commands, "bookmarkPages").mockResolvedValue({
    status: "error",
    error: { code: "internal", message: "the catalog is read-only" },
  });
  const shown: Notice[] = [];

  await commandsShowing(shown).bookmark([namedBook("v1", {}).id]);

  expect(shown).toEqual([
    expect.objectContaining({
      title: "Couldn’t keep the bookmark",
      mayLapse: true,
    }),
  ]);
});

test("lets the warning that books couldn't be removed lapse, as they can be removed again", async () => {
  vi.spyOn(commands, "removeFromLibrary").mockResolvedValue({
    status: "error",
    error: { code: "internal", message: "the catalog is read-only" },
  });
  const shown: Notice[] = [];

  await commandsShowing(shown).remove([], false);

  expect(shown).toEqual([
    expect.objectContaining({
      title: "Couldn’t remove them. Try again.",
      mayLapse: true,
    }),
  ]);
});

function bookIntegration(
  initial: readonly number[],
  mask?: { readonly isOn: () => boolean; readonly ready: () => Promise<void> },
) {
  const found = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");
  if (found === undefined) {
    throw new Error("invalid fixture book id");
  }
  const id = found;
  const kept = new Set(initial);
  const write = vi
    .spyOn(commands, "bookmarkPages")
    .mockImplementation((_book, pages, isOn) => {
      for (const page of pages) {
        if (isOn) {
          kept.add(page);
        } else {
          kept.delete(page);
        }
      }
      return Promise.resolve({ status: "ok", data: null });
    });
  const undo = new Map<number, number[]>();
  const versions = new Map<number, number>();
  let lastId = 0;
  const idFor = (pages: number[]) => {
    const receipt = Object.assign(++lastId, {
      __brand: "LibraryUndoId" as const,
    });
    undo.set(receipt, pages);
    for (const page of pages) {
      kept.delete(page);
      versions.set(page, receipt);
    }
    return receipt;
  };
  vi.spyOn(commands, "removeBookmarksUndoable").mockImplementation(
    (_book, pages) => {
      const cleared = pages.filter((page) => kept.has(page));
      return Promise.resolve({
        status: "ok",
        data: {
          cleared: cleared.length === 0 ? [] : [{ book: id, pages: cleared }],
          undo: cleared.length === 0 ? null : idFor(cleared),
        },
      });
    },
  );
  vi.spyOn(commands, "clearBookmarksUndoable").mockImplementation(() => {
    const pages = [...kept];
    return Promise.resolve({
      status: "ok",
      data: { cleared: [{ book: id, pages }], undo: idFor(pages) },
    });
  });
  const additions = new Map<number, number[]>();
  vi.spyOn(commands, "addBookmarksUndoable").mockImplementation(async () => {
    const pages = kept.has(0) ? [] : [0];
    if (pages.length === 0)
      return { status: "ok", data: { added: [], undo: null } };
    const receipt = Object.assign(++lastId, {
      __brand: "LibraryUndoId" as const,
    });
    await commands.bookmarkPages(id, pages, true);
    additions.set(receipt, pages);
    for (const page of pages) versions.set(page, receipt);
    return {
      status: "ok",
      data: { added: [{ book: id, pages }], undo: receipt },
    };
  });
  vi.spyOn(commands, "undoBookmarkAddition").mockImplementation(
    async (receipt) => {
      const pages = (additions.get(receipt) ?? []).filter(
        (page) => kept.has(page) && versions.get(page) === receipt,
      );
      if (pages.length === 0) return { status: "ok", data: { removed: [] } };
      await commands.bookmarkPages(id, pages, false);
      additions.delete(receipt);
      return { status: "ok", data: { removed: [{ book: id, pages }] } };
    },
  );
  const restore = vi
    .spyOn(commands, "undoLibraryChange")
    .mockImplementation((receipt) => {
      const pages = undo.get(receipt);
      if (
        pages === undefined ||
        pages.some((page) => kept.has(page) || versions.get(page) !== receipt)
      ) {
        return Promise.resolve({ status: "ok", data: "unavailable" });
      }
      for (const page of pages) {
        kept.add(page);
      }
      return Promise.resolve({ status: "ok", data: "restored" });
    });
  vi.spyOn(commands, "dismissLibraryUndo").mockResolvedValue({
    status: "ok",
    data: null,
  });
  const notices = new Notices(undefined, "infoBars", false);
  const shown = vi.spyOn(notices, "show");
  const reader = new ReaderBookmarks(
    notices,
    commands,
    mask?.isOn ?? (() => false),
    mask?.ready,
  );
  const readAgain = vi.fn();
  const series = seriesBookCommands({
    bookmarks: reader,
    listed: () => ({ kind: "loaded", items: [], isComplete: true }),
    notices,
    readAgain,
  });
  function open() {
    const session = reader.open(
      {
        id,
        title: "Sample Book",
        kind: null,
        numbers: null,
        position: 1,
        bookmarkedPages: [...kept],
      },
      () => () => undefined,
    );
    if (session === null) {
      throw new Error("expected a library book");
    }
    return session;
  }
  return {
    id,
    kept,
    write,
    notices,
    open,
    series,
    shown,
    restore,
    readAgain,
    reader,
  };
}

test("a newer Series bookmark supersedes a Reader removal receipt for the entire spread", async () => {
  const { id, kept, write, notices, open, series, shown, restore } =
    bookIntegration([0, 1]);
  const reader = open();
  reader.change({ pages: [0, 1], isOn: false }, "undo");
  await vi.waitFor(() => {
    expect(notices.undoOffer).toBeDefined();
  });
  reader.close();

  await series.bookmark([id]);
  notices.undo();

  await vi.waitFor(() => {
    expect(shown.mock.lastCall?.[0].title).toBe(
      "This change can no longer be undone.",
    );
  });
  expect(restore).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect([...kept]).toEqual([0]);
});

test("Series removal and restore replace an old Reader Undo's ownership", async () => {
  const { id, write, notices, open, series } = bookIntegration([]);
  const reader = open();
  reader.change({ pages: [0], isOn: true }, "undo");
  await vi.waitFor(() => {
    expect(notices.undoOffer).toBeDefined();
  });
  reader.close();
  const oldUndo = notices.undoOffer?.undo;

  await series.removeBookmarks([id], () => "Bookmarks removed");
  const reopened = open();
  expect([...reopened.pages]).toEqual([]);
  notices.undo();
  await vi.waitFor(() => {
    expect([...reopened.pages]).toEqual([0]);
  });
  oldUndo?.();
  expect(write).toHaveBeenCalledTimes(1);
  reopened.close();
});

test("a Reader Undo waits for an overlapping Series clear before checking ownership", async () => {
  const { id, kept, write, notices, open, series } = bookIntegration([]);
  const reader = open();
  reader.change({ pages: [0], isOn: true }, "undo");
  await vi.waitFor(() => {
    expect(notices.undoOffer).toBeDefined();
  });
  reader.close();
  const clearing = Promise.withResolvers<undefined>();
  vi.mocked(commands.clearBookmarksUndoable).mockImplementationOnce(
    async () => {
      await clearing.promise;
      kept.clear();
      return {
        status: "ok",
        data: { cleared: [{ book: id, pages: [0] }], undo: null },
      };
    },
  );

  const removed = series.removeBookmarks([id], () => "Bookmarks removed");
  notices.undo();
  expect(write).toHaveBeenCalledTimes(1);
  clearing.resolve(undefined);
  await removed;

  expect(write).toHaveBeenCalledTimes(1);
  const reopened = open();
  expect([...reopened.pages]).toEqual([]);
  reopened.close();
});

test("a hung receipt releases the book and retry reaches the core", async () => {
  vi.useFakeTimers();
  try {
    const { id, notices, open, series, shown, restore, readAgain } =
      bookIntegration([0]);
    const reader = open();
    const hung =
      Promise.withResolvers<
        Awaited<ReturnType<typeof commands.undoLibraryChange>>
      >();
    restore.mockReturnValueOnce(hung.promise);
    await series.removeBookmarks([id], () => "Bookmarks removed");
    readAgain.mockClear();
    notices.undo();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(reader.isPending([0])).toBe(false);
    shown.mock.lastCall?.[0].action?.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(restore).toHaveBeenCalledTimes(2);
    expect([...reader.pages]).toEqual([0]);
    expect(readAgain).toHaveBeenCalledTimes(1);
    hung.resolve({ status: "ok", data: "restored" });
    await vi.advanceTimersByTimeAsync(0);
    expect(readAgain).toHaveBeenCalledTimes(1);
    reader.close();
  } finally {
    vi.useRealTimers();
  }
});

test("a late success refreshes once and cannot replace a newer removal", async () => {
  vi.useFakeTimers();
  try {
    const { id, kept, notices, open, series, shown, restore, readAgain } =
      bookIntegration([0]);
    const reader = open();
    const hung =
      Promise.withResolvers<
        Awaited<ReturnType<typeof commands.undoLibraryChange>>
      >();
    restore.mockImplementationOnce(() => {
      kept.add(0);
      return hung.promise;
    });
    await series.removeBookmarks([id], () => "Bookmarks removed");
    notices.undo();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(reader.isPending([0])).toBe(false);
    const retry = shown.mock.lastCall?.[0];
    const withdraw = vi.spyOn(notices, "withdraw");
    await series.removeBookmarks([id], () => "Bookmarks removed again");
    readAgain.mockClear();
    hung.resolve({ status: "ok", data: "restored" });
    await vi.advanceTimersByTimeAsync(0);

    expect([...reader.pages]).toEqual([]);
    expect(readAgain).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(retry);
    retry?.action?.run();
    await vi.advanceTimersByTimeAsync(0);
    expect(restore).toHaveBeenCalledTimes(1);
    reader.close();
  } finally {
    vi.useRealTimers();
  }
});

test("a swipe addition without changed pages refreshes the list without offering Undo", async () => {
  const { id, notices, readAgain, series } = bookIntegration([0]);

  const result = await series.bookmark([id], () => "Book bookmarked");

  expect(result).toEqual({ newlyBookmarked: [], failed: false });
  expect(commands.addBookmarksUndoable).toHaveBeenCalledWith([
    { book: id, pages: [0] },
  ]);
  expect(notices.undoOffer).toBeUndefined();
  expect(readAgain).toHaveBeenCalledTimes(1);
});

test("reflects a late restore across mounts after a different page changes", async () => {
  vi.useFakeTimers();
  try {
    const { id, notices, open, series, restore, kept, reader } =
      bookIntegration([0]);
    const first = open();
    const held =
      Promise.withResolvers<
        Awaited<ReturnType<typeof commands.undoLibraryChange>>
      >();
    restore.mockReturnValueOnce(held.promise);
    await series.removeBookmarks([id], () => "Removed");
    notices.undo();
    first.close();
    await vi.advanceTimersByTimeAsync(5_000);

    const reopened = open();
    expect(reopened.notes.isRestoring(0)).toBe(true);
    reopened.notes.edit(0, "Would overwrite the restored note");
    expect(reopened.notes.draft(0)).toBeUndefined();
    await reader.bookmarkPages(id, [1], true);
    kept.add(0);
    held.resolve({ status: "ok", data: "restored" });
    await vi.advanceTimersByTimeAsync(0);

    expect([...reopened.pages].sort()).toEqual([0, 1]);
    expect(reopened.notes.isRestoring(0)).toBe(false);
    reopened.close();
  } finally {
    vi.useRealTimers();
  }
});

test("a spent addition retry withdraws its warning on late success and a blank clear cannot re-add the page", async () => {
  vi.useFakeTimers();
  try {
    const { id, notices, open, series, shown, kept } = bookIntegration([]);
    const reader = open();
    const held =
      Promise.withResolvers<
        Awaited<ReturnType<typeof commands.undoBookmarkAddition>>
      >();
    const undo = vi.mocked(commands.undoBookmarkAddition);
    undo.mockImplementationOnce(() => {
      kept.delete(0);
      return held.promise;
    });
    const withdraw = vi.spyOn(notices, "withdraw");
    vi.spyOn(commands, "setBookmarkNote").mockResolvedValue({
      status: "ok",
      data: null,
    });
    await series.bookmark([id], () => "Added");
    notices.undo();
    await vi.advanceTimersByTimeAsync(5_000);
    const retry = shown.mock.lastCall?.[0];
    reader.notes.edit(0, "");
    reader.notes.save(0, "");
    await vi.advanceTimersByTimeAsync(0);
    retry?.action?.run();
    await vi.advanceTimersByTimeAsync(0);
    const unavailable = shown.mock.lastCall?.[0];
    expect(unavailable?.title).toBe("This change can no longer be undone.");

    held.resolve({
      status: "ok",
      data: { removed: [{ book: id, pages: [0] }] },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect([...reader.pages]).toEqual([]);
    expect(withdraw).toHaveBeenCalledWith(unavailable);
    reader.close();
  } finally {
    vi.useRealTimers();
  }
});

test("waits before saving a note and skips a write if the mask returns", async () => {
  const ready = Promise.withResolvers<undefined>();
  let masked = false;
  const { reader, open } = bookIntegration([], {
    isOn: () => masked,
    ready: () => ready.promise,
  });
  const session = open();
  const write = vi
    .spyOn(commands, "setBookmarkNote")
    .mockResolvedValue({ status: "ok", data: null });

  session.notes.edit(0, "Draft");
  session.notes.save(0, "Draft");
  expect(write).not.toHaveBeenCalled();
  masked = true;
  reader.clearNoteDrafts();
  ready.resolve(undefined);
  await vi.waitFor(() => {
    expect(session.isPending([0])).toBe(false);
  });

  expect(write).not.toHaveBeenCalled();
  expect(session.notes.draft(0)).toBeUndefined();
  session.close();
});

test("undo restores only the pages native removed from a stale spread", async () => {
  const { kept, notices, open } = bookIntegration([0, 1]);
  const reader = open();
  kept.delete(1);

  reader.change({ pages: [0, 1], isOn: false }, "undo");
  await vi.waitFor(() => {
    expect([...reader.pages]).toEqual([]);
    expect(notices.undoOffer?.title).toBe("Bookmark on page 1 removed");
  });
  notices.undo();
  await vi.waitFor(() => {
    expect([...reader.pages]).toEqual([0]);
  });
  expect([...kept]).toEqual([0]);
  reader.close();
});

test("a removal with no native changes clears the stale Reader marker", async () => {
  const { kept, notices, open } = bookIntegration([0]);
  const reader = open();
  kept.clear();

  reader.change({ pages: [0], isOn: false }, "undo");

  await vi.waitFor(() => {
    expect([...reader.pages]).toEqual([]);
  });
  expect(notices.undoOffer).toBeUndefined();
  reader.close();
});
