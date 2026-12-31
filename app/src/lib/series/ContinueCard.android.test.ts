import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type {
  Platform,
  SeriesBook,
  SeriesOverview,
} from "#lib/ipc/bindings.ts";
import type { ShownCover } from "#lib/library/series-look.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import ContinueCardHarness from "./ContinueCardHarness.svelte";

const PHONE = { width: 400, height: 800 } as const;
const STAND_IN: ShownCover = { kind: "standIn" };
const CONTINUE_WELL_WIDTH = 64;
const BOOK_SIZE = 24;
const LIGHT_MUTED = "rgb(88, 97, 90)";

const BOOK: SeriesBook = {
  id: "0190a3e4-0000-8000-8000-0000000000b1" as SeriesBook["id"],
  position: 3,
  title: "Volume 3",
  ownTitle: null,
  cover: null,
  addedAtMs: 0,
  reading: { state: "started", page: 14 },
  pageCount: 192,
  isBookmarked: false,
  isFirstPageBookmarked: false,
  isNew: false,
  file: { kind: "present" },
  kind: null,
  numbers: null,
  volume: null,
  section: "volumes",
};

const OVERVIEW: SeriesOverview = {
  id: "0190a3e4-0000-8000-8000-0000000000a1" as SeriesOverview["id"],
  localNumber: 161,
  title: "Sample Series 04",
  year: null,
  bookCount: 8,
  readCount: 2,
  bookmarkCount: 0,
  connection: { kind: "connected" },
  cover: null,
  folder: null,
  folderPath: [],
  upNext: BOOK,
  format: null,
  creators: [],
  summary: null,
  tags: [],
  related: [],
  secondsLeft: null,
  sections: [],
  volumesRead: null,
  missingVolumes: [],
  lastVolume: null,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function cardOn(platform: Platform) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(ContinueCardHarness, { overview: OVERVIEW });
  const card = page.getByRole("region").element();
  const type = (element: Element | null) => {
    const style = element === null ? undefined : getComputedStyle(element);
    return [
      style?.fontSize,
      style?.lineHeight,
      style?.fontWeight,
      style?.letterSpacing,
    ];
  };
  const link = page.getByRole("link").element();
  return {
    fill: getComputedStyle(card).backgroundColor,
    border: getComputedStyle(card).borderTopWidth,
    title: type(card.querySelector("h2")),
    sub: type(card.querySelector("p")),
    count: type(card.querySelector("p:last-of-type")),
    glyph: link.querySelector("svg") === null ? "font" : "svg",
  };
}

test("draws an Android phone's continue card on the control fill with Android type and a Material play icon", async () => {
  expect(await cardOn("android")).toEqual({
    fill: "rgb(219, 229, 220)",
    border: "0px",
    title: ["16px", "24px", "500", "0.15px"],
    sub: ["14px", "20px", "400", "0.25px"],
    count: ["14px", "20px", "400", "0.25px"],
    glyph: "font",
  });
});

test("draws an iPhone's continue card with the iPhone's body size in its title", async () => {
  const drawn = await cardOn("ios");

  expect(drawn).toEqual({
    fill: "oklch(1 0 0)",
    border: "1px",
    title: ["17px", "22px", "600", "normal"],
    sub: ["14px", "20px", "400", "normal"],
    count: ["14px", "20px", "400", "normal"],
    glyph: "font",
  });
});

async function awayCardOn(
  platform: Platform,
  found: string[] = [],
  size: { readonly width: number; readonly height: number } = PHONE,
) {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  return render(ContinueCardHarness, {
    overview: {
      ...OVERVIEW,
      upNext: { ...BOOK, file: { kind: "notConnected" } },
    },
    onFind: ({ title }: SeriesBook) => found.push(title),
  });
}

test("turns Continue into Find the folder while the next book isn't connected on an Android phone", async () => {
  const found: string[] = [];
  const screen = await awayCardOn("android", found);

  await screen
    .getByRole("button", { name: "Find the folder for Volume 3" })
    .click();

  expect({
    links: screen.getByRole("link").elements().length,
    found,
  }).toEqual({ links: 0, found: ["Volume 3"] });
});

test.each([
  ["iPhone", PHONE],
  ["iPhone on its side", { width: 844, height: 390 }],
  ["iPad", { width: 1180, height: 820 }],
] as const)(
  "turns Continue into Find the folder and keeps the place reached while the next book isn't connected on an %s",
  async (_device, size) => {
    const found: string[] = [];
    const screen = await awayCardOn("ios", found, size);

    await screen
      .getByRole("button", { name: "Find the folder for Volume 3" })
      .click();

    await expect.element(screen.getByText(/page 14 of 192/i)).toBeVisible();
    expect({
      links: screen.getByRole("link").elements().length,
      found,
    }).toEqual({ links: 0, found: ["Volume 3"] });
  },
);

test("keeps Continue while the next book isn't connected on a desktop", async () => {
  const screen = await awayCardOn("linux", [], { width: 1280, height: 800 });

  await expect
    .element(screen.getByRole("link", { name: "Continue Volume 3 at page 14" }))
    .toBeVisible();
});

test("turns Continue into Find the folder while the next book isn't connected on an Android tablet", async () => {
  const found: string[] = [];
  const screen = await awayCardOn("android", found, {
    width: 900,
    height: 800,
  });

  await screen
    .getByRole("button", { name: "Find the folder for Volume 3" })
    .click();

  expect(found).toEqual(["Volume 3"]);
});

test("says how far into a long strip's chapter reading has got", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");

  const screen = await render(ContinueCardHarness, {
    overview: {
      ...OVERVIEW,
      upNext: {
        ...BOOK,
        title: "Chapter 138",
        reading: { state: "started", page: 33 },
        pageCount: 64,
      },
    },
    place: "howFarIn",
  });

  await expect
    .element(screen.getByText("Chapter 138, halfway", { exact: true }))
    .toBeVisible();
});

test("says the page reading has got to in a paged chapter", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");

  const screen = await render(ContinueCardHarness, { overview: OVERVIEW });

  await expect
    .element(screen.getByText("Volume 3, page 14 of 192", { exact: true }))
    .toBeVisible();
});

test("says the page of a long strip's chapter whose pages aren't counted", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");

  const screen = await render(ContinueCardHarness, {
    overview: {
      ...OVERVIEW,
      upNext: {
        ...BOOK,
        title: "Chapter 138",
        reading: { state: "started", page: 1 },
        pageCount: 0,
      },
    },
    place: "howFarIn",
  });

  await expect
    .element(screen.getByText("Chapter 138, page 1", { exact: true }))
    .toBeVisible();
});

interface ContinueWell {
  readonly fill: string;
  readonly width: number;
  readonly book: {
    readonly display: string;
    readonly colour: string;
    readonly size: readonly [number, number];
    readonly offCentre: readonly [number, number];
  };
}

async function continueWellOn(
  platform: Platform,
  cover: ShownCover,
): Promise<ContinueWell> {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(ContinueCardHarness, { overview: OVERVIEW, cover });
  const well = document.querySelector<HTMLElement>("[data-continue-cover]");
  if (well === null) {
    throw new Error("the card drew no cover well");
  }
  const book = well.querySelector<HTMLElement>("[data-icon=book]");
  const behind = well.getBoundingClientRect();
  const drawn = book?.getBoundingClientRect();
  return {
    fill: getComputedStyle(well).backgroundColor,
    width: behind.width,
    book: {
      display: book === null ? "absent" : getComputedStyle(book).display,
      colour: book === null ? "" : getComputedStyle(book).color,
      size: [drawn?.width ?? 0, drawn?.height ?? 0],
      offCentre: [
        Math.round(
          (drawn?.x ?? 0) +
            (drawn?.width ?? 0) / 2 -
            (behind.x + behind.width / 2),
        ),
        Math.round(
          (drawn?.y ?? 0) +
            (drawn?.height ?? 0) / 2 -
            (behind.y + behind.height / 2),
        ),
      ],
    },
  };
}

test("sets a stand-in cover in the page colour on an Android phone's continue card, with the book in its middle", async () => {
  const well = await continueWellOn("android", STAND_IN);

  expect(well).toEqual({
    fill: getComputedStyle(document.body).backgroundColor,
    width: CONTINUE_WELL_WIDTH,
    book: {
      display: "block",
      colour: LIGHT_MUTED,
      size: [BOOK_SIZE, BOOK_SIZE],
      offCentre: [0, 0],
    },
  });
});

test("keeps an iPhone's stand-in well in the fill of its missing-cover well, with no book", async () => {
  const missing = await continueWellOn("ios", { kind: "none" });
  document.body.replaceChildren();

  const standIn = await continueWellOn("ios", STAND_IN);

  expect([standIn.fill, standIn.book.display]).toEqual([missing.fill, "none"]);
});
