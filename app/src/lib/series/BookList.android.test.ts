import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform, type PhonePlatform } from "#lib/page/platform.ts";

import { pageListeners } from "../../../tests/components/page-listeners";
import {
  swipeAcross,
  touchedAt,
} from "../../../tests/components/row-swipe-finger";

import { book } from "./book-fixture.ts";
import BookListHarness from "./BookListHarness.svelte";

const PHONE = { width: 400, height: 800 } as const;

const BOOKS = [book(1, { state: "read" }), book(2, { state: "notStarted" })];

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function rowsOn(platform: PhonePlatform) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(BookListHarness, {
    phone: platform,
    books: BOOKS,
  });
  await expect.element(page.getByText("Volume 2").first()).toBeVisible();
  const titles = [...document.querySelectorAll('[data-slot="item-title"]')];
  const subtitles = [
    ...document.querySelectorAll('[data-slot="item-description"]'),
  ];
  const type = (element: Element | undefined) => {
    const style = element === undefined ? undefined : getComputedStyle(element);
    return [
      style?.fontSize,
      style?.lineHeight,
      style?.fontWeight,
      style?.letterSpacing,
      style?.color,
    ];
  };
  return {
    titles: titles.map(type),
    subtitle: type(subtitles[0]),
    rowHeight: titles[0]?.closest("a")?.getBoundingClientRect().height,
  };
}

test("sets an Android phone's book rows in Android's 16px title and 14px summary type, the read title muted", async () => {
  const drawn = await rowsOn("android");

  expect(drawn).toEqual({
    titles: [
      ["16px", "24px", "400", "0.5px", "rgb(88, 97, 90)"],
      ["16px", "24px", "400", "0.5px", "rgb(44, 53, 46)"],
    ],
    subtitle: ["14px", "20px", "400", "0.25px", "rgb(88, 97, 90)"],
    rowHeight: 72,
  });
});

test("keeps an iPhone's book row titles as they were", async () => {
  const drawn = await rowsOn("ios");

  expect(drawn).toEqual({
    titles: [
      ["17px", "22px", "400", "-0.43px", "oklch(0.5 0.01 286)"],
      ["17px", "22px", "400", "-0.43px", "oklch(0.145 0 0)"],
    ],
    subtitle: ["15px", "20px", "400", "-0.23px", "oklch(0.5 0.01 286)"],
    rowHeight: 72,
  });
});

const SHORT_SWIPE_PX = 90;

for (const platform of ["ios", "android"] as const) {
  test(`takes a press on a book's swipe action from the moment the row opens, while it still slides off it, on ${platform}`, async () => {
    await rowsOn(platform);
    const row = document.querySelector("[data-swiped]");
    if (row === null) {
      throw new Error("no book row to swipe");
    }

    swipeAcross(row, SHORT_SWIPE_PX);
    flushSync();

    const action = document.querySelector("[data-swipe-action]");
    expect(row.getAnimations()).toHaveLength(1);
    expect(touchedAt(row)?.closest("a")).toBe(null);
    expect(action?.contains(touchedAt(action))).toBe(true);
  });
}

const FULL_SWIPE_PX = 300;

function touch(
  target: Element,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  { id, across }: { readonly id: number; readonly across: number },
): void {
  const box = target.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      pointerId: id,
      isPrimary: true,
      bubbles: true,
      clientX: box.x + across,
      clientY: box.y + box.height / 2,
    }),
  );
}

for (const platform of ["ios", "android"] as const) {
  for (const ending of ["pointerup", "pointercancel"] as const) {
    test(`puts a swiped book back on a ${ending} outside the list and takes the next swipe and hold on ${platform}`, async () => {
      const swiped: string[] = [];
      const held: string[] = [];
      await page.viewport(PHONE.width, PHONE.height);
      followCorePlatform(platform);
      await render(BookListHarness, {
        phone: platform,
        books: BOOKS,
        onSwiped: ({ title }: SeriesBook) => swiped.push(title),
        onStartPicking: ({ title }: SeriesBook) => held.push(title),
      });
      const [first, second] = [
        ...document.querySelectorAll<HTMLElement>("[data-swiped]"),
      ];
      if (first === undefined || second === undefined) {
        throw new Error("no book rows to swipe");
      }
      touch(first, "pointerdown", { id: 1, across: 20 });
      touch(first, "pointermove", { id: 1, across: 20 + FULL_SWIPE_PX });

      touch(document.body, ending, { id: 1, across: 20 });

      flushSync();
      expect(swiped).toEqual([]);
      expect(Number.parseFloat(first.style.translate)).toBe(0);
      touch(second, "pointerdown", { id: 2, across: 20 });
      touch(second, "pointermove", { id: 2, across: 20 + FULL_SWIPE_PX });
      touch(second, "pointerup", { id: 2, across: 20 + FULL_SWIPE_PX });
      expect(swiped).toEqual(["Volume 2"]);
      if (platform === "android") {
        touch(first, "pointerdown", { id: 3, across: 20 });
        await expect.poll(() => held).toEqual(["Volume 1"]);
      }
    });
  }
}

test("listens to the page no longer once it is left with a finger on a book", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  const { unmount } = await render(BookListHarness, {
    phone: "android",
    books: BOOKS,
  });
  const row = document.querySelector("[data-swiped]");
  if (row === null) {
    throw new Error("no book row to swipe");
  }
  const listeners = pageListeners();
  touch(row, "pointerdown", { id: 1, across: 20 });
  touch(row, "pointermove", { id: 1, across: 20 + FULL_SWIPE_PX });
  const held = listeners.left().length;

  await unmount();

  expect(held).toBeGreaterThan(0);
  expect(listeners.left()).toEqual([]);
});

const AWAY_BOOKS = [
  { ...book(1, { state: "read" }), file: { kind: "notConnected" } },
  book(2),
] satisfies SeriesBook[];

async function awayRowsOn(platform: PhonePlatform, touched: string[] = []) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  return render(BookListHarness, {
    phone: platform,
    books: AWAY_BOOKS,
    onNotConnected: ({ title }: SeriesBook) => touched.push(title),
  });
}

test("keeps a book that isn't connected from opening and tags its summary on an Android phone", async () => {
  const touched: string[] = [];
  const screen = await awayRowsOn("android", touched);

  const away = screen.getByRole("button", { name: /^Volume 1/ });
  await away.click();

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect({
    links: screen.getByRole("link").elements().length,
    touched,
  }).toEqual({ links: 1, touched: ["Volume 1"] });
});

test("keeps opening a book that isn't connected on an iPhone", async () => {
  const screen = await awayRowsOn("ios");

  await expect.element(screen.getByText("Volume 2")).toBeVisible();
  expect({
    links: screen.getByRole("link").elements().length,
    tags: screen.getByText("Not connected").elements().length,
  }).toEqual({ links: 2, tags: 0 });
});

test("keeps a book that isn't connected from opening and tags it on an Android tablet", async () => {
  const touched: string[] = [];
  await page.viewport(900, 800);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  const screen = await render(BookListHarness, {
    phone: undefined,
    books: AWAY_BOOKS,
    onNotConnected: ({ title }: SeriesBook) => touched.push(title),
  });

  const away = screen.getByRole("button", { name: /^Volume 1/ });
  await away.click();

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect({
    links: screen.getByRole("link").elements().length,
    touched,
  }).toEqual({ links: 1, touched: ["Volume 1"] });
});

const BOARD_ROW = {
  height: 72,
  heightWithProgress: 80,
  linesInset: 14,
  titleTopWithProgress: 12,
  stripTop: 64,
  strip: 4,
  badgeGap: 8,
} as const;

const STARTED_BOOK = book(2, { state: "started", page: 9 });
const NEW_BOOK: SeriesBook = { ...book(3), isNew: true };

function rowOf(title: string): HTMLElement {
  const row = page
    .getByText(title, { exact: true })
    .element()
    .closest<HTMLElement>("a, button");
  if (row === null) {
    throw new Error(`${title} has no row`);
  }
  return row;
}

function placeIn(row: HTMLElement) {
  const box = row.getBoundingClientRect();
  const title = row.querySelector('[data-slot="item-title"]');
  const summary = row.querySelector('[data-slot="item-description"]');
  const strip = row.querySelector('[role="progressbar"]');
  if (title === null || summary === null) {
    throw new Error("the row has no title or summary");
  }
  return {
    top: box.top,
    height: box.height,
    titleTop: title.getBoundingClientRect().top - box.top,
    belowSummary: box.bottom - summary.getBoundingClientRect().bottom,
    stripTop:
      strip === null ? undefined : strip.getBoundingClientRect().top - box.top,
    strip: strip?.getBoundingClientRect().height,
  };
}

async function androidRows(books: readonly SeriesBook[]) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  const screen = await render(BookListHarness, { phone: "android", books });
  await expect.element(page.getByText("Volume 1").first()).toBeVisible();
  return screen;
}

test("centres the two lines of an Android phone's book row that has no progress", async () => {
  await androidRows([book(1, { state: "read" }), NEW_BOOK]);

  const read = placeIn(rowOf("Volume 1"));

  expect({
    height: read.height,
    titleTop: read.titleTop,
    belowSummary: read.belowSummary,
    strip: read.strip,
  }).toEqual({
    height: BOARD_ROW.height,
    titleTop: BOARD_ROW.linesInset,
    belowSummary: BOARD_ROW.linesInset,
    strip: undefined,
  });
});

test("grows an Android phone's book row with progress to 80px, its strip 8px below the summary", async () => {
  await androidRows([book(1, { state: "read" }), STARTED_BOOK]);

  const started = placeIn(rowOf("Volume 2"));

  expect({
    height: started.height,
    titleTop: started.titleTop,
    stripTop: started.stripTop,
    strip: started.strip,
  }).toEqual({
    height: BOARD_ROW.heightWithProgress,
    titleTop: BOARD_ROW.titleTopWithProgress,
    stripTop: BOARD_ROW.stripTop,
    strip: BOARD_ROW.strip,
  });
});

test("sets an Android phone's New badge 8px after the book's title", async () => {
  await androidRows([book(1), NEW_BOOK]);
  const row = rowOf("Volume 3");
  const title = row.querySelector('[data-slot="item-title"]');
  const badge = row.querySelector('[data-slot="badge"]');
  if (title === null || badge === null) {
    throw new Error("the row has no title or badge");
  }

  expect(
    badge.getBoundingClientRect().left - title.getBoundingClientRect().right,
  ).toBe(BOARD_ROW.badgeGap);
});

test("grows only the row of a book that gains progress while the list is open", async () => {
  const screen = await androidRows([
    book(1, { state: "read" }),
    book(2),
    book(3),
  ]);
  const before = ["Volume 1", "Volume 2", "Volume 3"].map(
    (title) => placeIn(rowOf(title)).top,
  );

  await screen.rerender({
    books: [book(1, { state: "read" }), STARTED_BOOK, book(3)],
  });
  await expect
    .poll(() => placeIn(rowOf("Volume 2")).height)
    .toBe(BOARD_ROW.heightWithProgress);

  expect(
    ["Volume 1", "Volume 2", "Volume 3"].map(
      (title) => placeIn(rowOf(title)).top,
    ),
  ).toEqual([
    before[0],
    before[1],
    (before[2] ?? 0) + BOARD_ROW.heightWithProgress - BOARD_ROW.height,
  ]);
});
