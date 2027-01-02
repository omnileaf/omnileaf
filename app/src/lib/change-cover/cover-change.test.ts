import { afterEach, expect, test, vi } from "vitest";

import type { CoverPage } from "#lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "#lib/ipc/fake-backend.ts";
import { installFakeIpc, removeFakeIpc } from "#lib/ipc/fake-ipc.ts";
import { Notices } from "#lib/notices/notices.ts";
import { book } from "#lib/series/book-fixture.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import {
  CoverChange,
  type CoverOutcome,
  type CoverSeries,
  type SetCover,
} from "./cover-change.svelte.ts";
import { type CoverSource, placedCover } from "./cover-source.ts";

type PagePath = CoverPage["path"];

const SERIES: CoverSeries = {
  id: "0190a3e4-0000-8000-8000-0000000000a4" as SeriesId,
  bookCount: 2,
  hasManySections: false,
  isOutOfReach: false,
  showsChosen: false,
};
const PAGE = { path: "pages/1", thumbnail: "thumbnails/1" };
const PICTURE = { path: "picked/1", width: 800, height: 1200 };
const SIZE = { width: 800, height: 1200 };
const WHOLE = { left: 0, top: 0, width: 800 };

afterEach(() => {
  localStorage.clear();
  removeFakeIpc(window);
});

function started(
  backend: Partial<FakeBackend> = {},
  {
    series = SERIES,
    outcome = "set",
  }: { series?: CoverSeries; outcome?: CoverOutcome } = {},
) {
  const count = series.bookCount;
  const forgotten = vi.fn();
  installFakeIpc(
    window,
    {
      seriesBooks: () => ({
        books: Array.from({ length: count }, (_, index) => book(index + 1)),
        next: null,
      }),
      coverPages: () => ({
        kind: "listed",
        pages: [PAGE],
        readingDirection: null,
      }),
      pickCoverPicture: () => ({ kind: "picked", picture: PICTURE }),
      forgetCoverPicture: forgotten,
      ...backend,
    },
    "omni://localhost/",
  );
  const notices = new Notices();
  const show = vi.spyOn(notices, "show").mockReturnValue(undefined);
  const withdraw = vi.spyOn(notices, "withdraw").mockReturnValue(undefined);
  const set = vi.fn<SetCover>().mockResolvedValue(outcome);
  let offered: CoverSeries | undefined = series;
  const change = new CoverChange(() => offered, notices, set);
  change.open();
  return {
    change,
    set,
    show,
    withdraw,
    forgotten,
    stopOffering: () => {
      offered = undefined;
      change.end();
    },
  };
}

const kinds = ({ steps }: CoverChange): string[] =>
  steps.map(({ kind }) => kind);

const placing = (change: CoverChange) => {
  const { shown } = change;
  if (shown?.kind !== "placing") {
    throw new Error(`placing, and not ${String(shown?.kind)}`);
  }
  return placedCover(shown.source, SIZE, WHOLE);
};

test("goes from the sheet to the books, a book's pages and the page placed, and back one screen at a time", async () => {
  const { change } = started();

  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);
  const through = kinds(change);
  change.goBack();
  const back = [kinds(change)];
  change.goBack();
  change.goBack();
  back.push(kinds(change));

  expect(through).toEqual(["sheet", "books", "pages", "placing"]);
  expect(back).toEqual([["sheet", "books", "pages"], ["sheet"]]);
});

test("goes straight to the pages of a series' only book", async () => {
  const { change } = started({}, { series: { ...SERIES, bookCount: 1 } });

  await change.chooseBook();

  expect(kinds(change)).toEqual(["sheet", "pages"]);
});

test("lists the only book when its file is gone, so that its row can say so", async () => {
  const { change } = started(
    {
      seriesBooks: () => ({
        books: [{ ...book(1), file: { kind: "missing" } }],
        next: null,
      }),
    },
    { series: { ...SERIES, bookCount: 1 } },
  );

  await change.chooseBook();

  expect(kinds(change)).toEqual(["sheet", "books"]);
});

test("goes back to the books when a book's pages are out of reach, and keeps that book apart", async () => {
  const { change } = started({ coverPages: () => ({ kind: "outOfReach" }) });
  await change.chooseBook();

  await change.choosePage(book(2));

  expect(kinds(change)).toEqual(["sheet", "books"]);
  expect([...change.away]).toEqual([book(2).id]);
});

test("starts a wide page on the side the reader opens its book from", async () => {
  const sides: unknown[] = [];
  for (const [readingDirection, chosen] of [
    ["rightToLeft", "leftToRight"],
    ["rightToLeft", null],
    [null, "rightToLeft"],
    [null, null],
  ] as const) {
    localStorage.clear();
    if (chosen !== null) {
      localStorage.setItem(`omnileaf.readingDirection.${SERIES.id}`, chosen);
    }
    const { change } = started({
      coverPages: () => ({ kind: "listed", pages: [PAGE], readingDirection }),
    });
    await change.choosePage(book(1));
    change.placePage("pages/1" as PagePath);
    sides.push(change.shown);
    removeFakeIpc(window);
  }

  expect(sides).toMatchObject([
    { source: { startsAt: "left" } },
    { source: { startsAt: "right" } },
    { source: { startsAt: "right" } },
    { source: { startsAt: "left" } },
  ]);
});

test("places a picked picture, and goes back from it to the sheet with the picture let go", async () => {
  const { change, forgotten } = started();

  await change.choosePicture();
  const through = kinds(change);
  change.goBack();

  expect(through).toEqual(["sheet", "placing"]);
  expect(kinds(change)).toEqual(["sheet"]);
  await vi.waitFor(() => {
    expect(forgotten).toHaveBeenCalledWith(PICTURE.path);
  });
});

test("opens nothing for a picture that can't be opened, and offers another", async () => {
  let pick: "cannotBeOpened" | "picked" = "cannotBeOpened";
  const { change, show } = started({
    pickCoverPicture: () =>
      pick === "picked"
        ? { kind: "picked", picture: PICTURE }
        : { kind: "cannotBeOpened" },
  });

  await change.choosePicture();
  const afterwards = kinds(change);
  pick = "picked";
  const notice = show.mock.calls[0]?.[0];
  notice?.action?.run();

  expect(afterwards).toEqual([]);
  expect([notice?.title, notice?.action?.label]).toEqual([
    "This picture couldn’t be opened",
    "Choose another",
  ]);
  await vi.waitFor(() => {
    expect(kinds(change)).toEqual(["sheet", "placing"]);
  });
});

test("stays on the sheet when the picker is left without a picture", async () => {
  const { change, show } = started({
    pickCoverPicture: () => ({ kind: "cancelled" }),
  });

  await change.choosePicture();

  expect(kinds(change)).toEqual(["sheet"]);
  expect(show).not.toHaveBeenCalled();
});

test("lets go of a picture that comes once the cover can no longer be changed", async () => {
  const picked = Promise.withResolvers<{
    kind: "picked";
    picture: typeof PICTURE;
  }>();
  const { change, forgotten, stopOffering } = started({
    pickCoverPicture: () => picked.promise,
  });

  const choosing = change.choosePicture();
  stopOffering();
  picked.resolve({ kind: "picked", picture: PICTURE });
  await choosing;

  expect(kinds(change)).toEqual([]);
  await vi.waitFor(() => {
    expect(forgotten).toHaveBeenCalledWith(PICTURE.path);
  });
});

test("leaves every screen once the cover is set", async () => {
  const { change, set, show } = started();
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(set.mock.calls[0]?.[0]).toMatchObject({
    choice: {
      kind: "page",
      page: "pages/1",
      placement: { left: 0, top: 0, width: 1_000_000 },
    },
  });
  expect(kinds(change)).toEqual([]);
  expect(show).not.toHaveBeenCalled();
});

test("keeps the picture as placed when it couldn't be set, and can't be left while it is being set", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set, show } = started();
  set.mockReturnValue(setting.promise);
  await change.choosePicture();
  const { shown } = change;

  const done = change.set(placing(change));
  change.goBack();
  const whileSetting = [change.isSetting, change.shown === shown];
  setting.resolve("failed");
  await done;

  expect(whileSetting).toEqual([true, true]);
  expect(change.isSetting).toBe(false);
  expect(change.shown).toBe(shown);
  expect(change.problem).toBe("failed");
  expect(show).not.toHaveBeenCalled();
});

test("says no more that a cover couldn't be changed once it is tried again or left", async () => {
  const { change, set } = started({}, { outcome: "failed" });
  await change.choosePicture();
  await change.set(placing(change));
  const afterFailing = change.problem;

  const again = Promise.withResolvers<CoverOutcome>();
  set.mockReturnValueOnce(again.promise);
  const trying = change.set(placing(change));
  const whileTrying = change.problem;
  again.resolve("failed");
  await trying;
  change.goBack();

  expect([afterFailing, whileTrying, change.problem]).toEqual([
    "failed",
    undefined,
    undefined,
  ]);
});

test("offers another picture when the one placed was let go meanwhile", async () => {
  const { change, show } = started({}, { outcome: "pictureGone" });
  await change.choosePicture();

  await change.set(placing(change));

  expect(kinds(change)).toEqual([]);
  expect(show.mock.calls[0]?.[0].action?.label).toBe("Choose another");
});

test("lists a book's pages again when the one placed is gone", async () => {
  const coverPages = vi
    .fn<FakeBackend["coverPages"]>()
    .mockReturnValue({ kind: "listed", pages: [PAGE], readingDirection: null });
  const { change, show } = started({ coverPages }, { outcome: "pageGone" });
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(kinds(change)).toEqual(["sheet", "books", "pages"]);
  expect(coverPages).toHaveBeenCalledTimes(2);
  expect(show.mock.calls.map(([{ title }]) => title)).toEqual([
    "Couldn’t change the cover. Try again.",
  ]);
});

test("leaves a page placed from elsewhere once it is gone", async () => {
  const { change, show } = started({}, { outcome: "pageGone" });
  change.end();
  change.place({
    kind: "page",
    path: "pages/1" as PagePath,
    startsAt: "left",
  });

  await change.set(placing(change));

  expect(kinds(change)).toEqual([]);
  expect(show).toHaveBeenCalledOnce();
});

test("goes back to the pages from one no cover can be made of, and says so", async () => {
  const coverPages = vi
    .fn<FakeBackend["coverPages"]>()
    .mockReturnValue({ kind: "listed", pages: [PAGE], readingDirection: null });
  const { change, show } = started(
    { coverPages },
    { outcome: "pageUnsupported" },
  );
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(kinds(change)).toEqual(["sheet", "books", "pages"]);
  expect(coverPages).toHaveBeenCalledOnce();
  expect(show.mock.calls.map(([{ title }]) => title)).toEqual([
    "This page can’t be used as a cover.",
  ]);
});

test("puts the original back at once from the sheet", async () => {
  const { change, set } = started();

  await change.useOriginal();

  expect(set.mock.calls).toEqual([["original"]]);
  expect(kinds(change)).toEqual([]);
});

test.each([
  { code: "bookUnreadable", said: "This book couldn’t be opened" },
  {
    code: "bookTookTooLong",
    said: "Couldn’t open this book. Try again later.",
  },
  {
    code: "coverPageGone",
    said: "This book has changed. Rescan your library, then choose again.",
  },
  { code: "internal", said: "Couldn’t open this book. Try again later." },
] as const)(
  "stays on the books when a book's pages can't be listed for $code",
  async ({ code, said }) => {
    const { change, show } = started({
      coverPages: () => {
        throw new CommandFailure({ code, message: "not listed" });
      },
    });
    await change.chooseBook();

    await change.choosePage(book(1));

    expect(kinds(change)).toEqual(["sheet", "books"]);
    expect([...change.away]).toEqual([]);
    expect(show.mock.calls.map(([{ title }]) => title)).toEqual([said]);
  },
);

test("says only why the pages can't be listed again after the one placed is gone", async () => {
  const coverPages = vi
    .fn<FakeBackend["coverPages"]>()
    .mockReturnValueOnce({
      kind: "listed",
      pages: [PAGE],
      readingDirection: null,
    })
    .mockImplementation(() => {
      throw new CommandFailure({ code: "coverPageGone", message: "changed" });
    });
  const { change, show } = started({ coverPages }, { outcome: "pageGone" });
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(kinds(change)).toEqual(["sheet", "books"]);
  expect(show.mock.calls.map(([{ title }]) => title)).toEqual([
    "This book has changed. Rescan your library, then choose again.",
  ]);
});

test("says that a book isn't connected when its pages can't be listed again", async () => {
  const coverPages = vi
    .fn<FakeBackend["coverPages"]>()
    .mockReturnValueOnce({
      kind: "listed",
      pages: [PAGE],
      readingDirection: null,
    })
    .mockReturnValue({ kind: "outOfReach" });
  const { change, show } = started({ coverPages }, { outcome: "pageGone" });
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(kinds(change)).toEqual(["sheet", "books"]);
  expect([...change.away]).toEqual([book(1).id]);
  expect(show.mock.calls.map(([{ title }]) => title)).toEqual([
    "This book isn’t connected",
  ]);
});

test("lists the only book when its pages are out of reach, so that its row can say so", async () => {
  const { change } = started(
    { coverPages: () => ({ kind: "outOfReach" }) },
    { series: { ...SERIES, bookCount: 1 } },
  );

  await change.chooseBook();

  expect(kinds(change)).toEqual(["sheet", "books"]);
  expect([...change.away]).toEqual([book(1).id]);
});

test("keeps a page placed while its book isn't connected", async () => {
  const { change, show } = started({}, { outcome: "notConnected" });
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  await change.set(placing(change));

  expect(kinds(change)).toEqual(["sheet", "books", "pages", "placing"]);
  expect(change.problem).toBe("notConnected");
  expect(show).not.toHaveBeenCalled();
});

test("goes back to the pages from one that doesn't show, and says so", async () => {
  const { change, show } = started();
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);

  change.sourceUnavailable();

  expect(kinds(change)).toEqual(["sheet", "books", "pages"]);
  expect(show).toHaveBeenCalledOnce();
});

test("offers another picture for a picked one that doesn't show", async () => {
  const { change, show, forgotten } = started();
  await change.choosePicture();

  change.sourceUnavailable();

  expect(kinds(change)).toEqual([]);
  expect(forgotten).toHaveBeenCalledWith(PICTURE.path);
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({
      action: expect.objectContaining({ label: "Choose another" }) as unknown,
    }),
  );
});

test("sets a cover once, however often it is asked while its screen goes", async () => {
  const { change, set, show } = started();
  await change.choosePicture();
  const cover = placing(change);

  await change.set(cover);
  await change.set(cover);

  expect(set).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
});

test("puts the original back once, however often it is asked while the sheet goes", async () => {
  const { change, set } = started();

  await change.useOriginal();
  await change.useOriginal();

  expect(set).toHaveBeenCalledOnce();
});

test.each([
  { outcome: "failed", said: "Couldn’t change the cover. Try again." },
  { outcome: "notConnected", said: "This book isn’t connected" },
  { outcome: "pageGone", said: "Couldn’t change the cover. Try again." },
  { outcome: "pageUnsupported", said: "This page can’t be used as a cover." },
  { outcome: "pictureGone", said: "This picture couldn’t be opened" },
] as const)(
  "says at once that a cover wasn't set when its screen closed meanwhile, for $outcome",
  async ({ outcome, said }) => {
    const setting = Promise.withResolvers<CoverOutcome>();
    const { change, set, show } = started();
    set.mockReturnValue(setting.promise);
    await change.choosePicture();
    const done = change.set(placing(change));

    change.end();
    setting.resolve(outcome);
    await done;
    await change.choosePicture();

    expect(
      show.mock.calls.map(([{ title, action }]) => [title, action]),
    ).toEqual([[said, undefined]]);
    expect(change.problem).toBeUndefined();
  },
);

test("lets go of a picture that couldn't be set once its screen closed", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set, forgotten } = started();
  set.mockReturnValue(setting.promise);
  await change.choosePicture();
  const done = change.set(placing(change));

  change.end();
  const whileSetting = forgotten.mock.calls.length;
  setting.resolve("failed");
  await done;

  expect(whileSetting).toBe(0);
  await vi.waitFor(() => {
    expect(forgotten.mock.calls).toEqual([[PICTURE.path]]);
  });
});

test("leaves the screens opened since alone once an earlier cover is set", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set } = started();
  set.mockReturnValue(setting.promise);
  await change.choosePicture();
  const done = change.set(placing(change));
  change.end();
  change.open();

  setting.resolve("set");
  await done;

  expect(kinds(change)).toEqual(["sheet"]);
});

test("goes back from screens opened since an earlier cover was left unanswered", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set, forgotten } = started();
  set.mockReturnValue(setting.promise);
  await change.choosePicture();
  const done = change.set(placing(change));
  change.end();
  await change.choosePicture();
  const reopened = kinds(change);

  change.goBack();
  const back = kinds(change);
  change.goBack();
  const closed = kinds(change);
  setting.resolve("set");
  await done;

  expect([reopened, back, closed]).toEqual([
    ["sheet", "placing"],
    ["sheet"],
    [],
  ]);
  await vi.waitFor(() => {
    expect(forgotten).toHaveBeenCalledOnce();
  });
});

test("lets go of a picture picked since an earlier cover was left unanswered", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set, forgotten } = started();
  set.mockReturnValue(setting.promise);
  await change.choosePicture();
  const done = change.set(placing(change));
  change.end();
  await change.choosePicture();

  change.end();

  await vi.waitFor(() => {
    expect(forgotten).toHaveBeenCalledOnce();
  });
  setting.resolve("set");
  await done;
});

test("shows no earlier problem over the next cover placed", async () => {
  const { change } = started({}, { outcome: "failed" });
  await change.chooseBook();
  await change.choosePage(book(1));
  change.placePage("pages/1" as PagePath);
  await change.set(placing(change));

  change.placePage("pages/2" as PagePath);

  expect(change.problem).toBeUndefined();
});

test("withdraws the offer of another picture once the page it came from goes", async () => {
  const pick = vi.fn(() => ({ kind: "cannotBeOpened" }) as const);
  const { change, show, withdraw } = started({ pickCoverPicture: pick });
  await change.choosePicture();
  const notice = show.mock.calls[0]?.[0];

  change.close();

  expect(notice?.title).toBe("This picture couldn’t be opened");
  expect(withdraw.mock.calls).toEqual([[notice]]);
});

test("lets go of a picture that comes once the page it was asked from is gone", async () => {
  const picked = Promise.withResolvers<{
    kind: "picked";
    picture: typeof PICTURE;
  }>();
  const { change, forgotten } = started({
    pickCoverPicture: () => picked.promise,
  });

  const choosing = change.choosePicture();
  change.close();
  picked.resolve({ kind: "picked", picture: PICTURE });
  await choosing;

  expect(kinds(change)).toEqual([]);
  await vi.waitFor(() => {
    expect(forgotten).toHaveBeenCalledWith(PICTURE.path);
  });
});

test("opens no picker where the cover can no longer be changed", async () => {
  const pick = vi.fn(() => ({ kind: "cancelled" }) as const);
  const { change, stopOffering } = started({ pickCoverPicture: pick });
  stopOffering();

  await change.choosePicture();

  expect(pick).not.toHaveBeenCalled();
});

function startedBeside(backend: Partial<FakeBackend> = {}) {
  const begun = started(backend);
  begun.change.layBooks("besidePages");
  return begun;
}

const pagesOf = ({ shown }: CoverChange): string | undefined =>
  shown?.kind === "pages" ? shown.book.id : undefined;

test("opens the first book that can be reached where the books stand beside the pages", async () => {
  const { change } = startedBeside({
    seriesBooks: () => ({
      books: [{ ...book(1), file: { kind: "missing" } }, book(2), book(3)],
      next: null,
    }),
  });

  await change.chooseBook();

  expect(kinds(change)).toEqual(["sheet", "books", "pages"]);
  expect(pagesOf(change)).toBe(book(2).id);
});

test("shows another book's pages in place of the last ones beside the books, and leaves both at once", async () => {
  const { change } = startedBeside();
  await change.chooseBook();

  await change.choosePage(book(2));
  const chosen = [kinds(change), pagesOf(change)];
  change.goBack();

  expect(chosen).toEqual([["sheet", "books", "pages"], book(2).id]);
  expect(kinds(change)).toEqual(["sheet"]);
});

test("goes back from the page placed to the book it is from, beside the others", async () => {
  const { change } = startedBeside();
  await change.chooseBook();
  await change.choosePage(book(2));
  change.placePage("pages/1" as PagePath);

  change.goBack();

  expect(pagesOf(change)).toBe(book(2).id);
});

test("leaves the place of the pages empty beside the books when they can't be listed, and asks no more by itself", async () => {
  const coverPages = vi
    .fn<FakeBackend["coverPages"]>()
    .mockReturnValue({ kind: "outOfReach" });
  const { change } = startedBeside({ coverPages });

  await change.chooseBook();

  expect(kinds(change)).toEqual(["sheet", "books"]);
  expect([...change.away]).toEqual([book(1).id]);
  expect(coverPages).toHaveBeenCalledTimes(1);
});

test("opens a book once a window that showed only the books has room for pages beside them", async () => {
  const { change } = started();
  await change.chooseBook();
  await vi.waitFor(() => {
    expect(change.books?.list.kind).toBe("loaded");
  });
  const before = kinds(change);

  change.layBooks("besidePages");

  await vi.waitFor(() => {
    expect(pagesOf(change)).toBe(book(1).id);
  });
  expect(before).toEqual(["sheet", "books"]);
});

test("goes back one screen at a time again once the books no longer stand beside the pages", async () => {
  const { change } = startedBeside();
  await change.chooseBook();

  change.layBooks("alone");
  change.goBack();

  expect(kinds(change)).toEqual(["sheet", "books"]);
});

test("opens no book for books left before they were listed", async () => {
  const listed = Promise.withResolvers<undefined>();
  const coverPages = vi.fn<FakeBackend["coverPages"]>();
  const { change } = startedBeside({
    seriesBooks: async () => {
      await listed.promise;
      return { books: [book(1), book(2)], next: null };
    },
    coverPages,
  });

  const choosing = change.chooseBook();
  change.goBack();
  listed.resolve(undefined);
  await choosing;

  expect(kinds(change)).toEqual(["sheet"]);
  expect(coverPages).not.toHaveBeenCalled();
});

const LEFT: CoverSource = {
  kind: "page",
  path: "pages/2" as PagePath,
  startsAt: "left",
};
const RIGHT: CoverSource = {
  kind: "page",
  path: "pages/3" as PagePath,
  startsAt: "left",
};

test("places the other of two pages side by side on the same screen, and leaves both at once", () => {
  const { change } = started();
  change.place(LEFT, { left: LEFT, right: RIGHT });

  change.placeSide("right");
  const placed = change.shown;
  const through = kinds(change);
  change.goBack();

  expect(placed).toMatchObject({ kind: "placing", source: RIGHT });
  expect(through).toEqual(["sheet", "placing"]);
  expect(kinds(change)).toEqual(["sheet"]);
});

test("keeps to the page whose cover is being set", async () => {
  const setting = Promise.withResolvers<CoverOutcome>();
  const { change, set } = started();
  set.mockReturnValue(setting.promise);
  change.place(LEFT, { left: LEFT, right: RIGHT });

  const done = change.set(placing(change));
  change.placeSide("right");
  const whileSetting = change.shown;
  setting.resolve("failed");
  await done;

  expect(whileSetting).toMatchObject({ source: LEFT });
  expect(change.problem).toBe("failed");
});

test("says no more why one page couldn't be set once the other is placed", async () => {
  const { change } = started({}, { outcome: "failed" });
  change.place(LEFT, { left: LEFT, right: RIGHT });
  await change.set(placing(change));

  change.placeSide("right");

  expect(change.problem).toBeUndefined();
});
