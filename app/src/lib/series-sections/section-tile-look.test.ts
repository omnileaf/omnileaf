import { clearMocks, mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { drawnAs } from "../../../tests/components/icon-artwork.ts";

import {
  boxesUnder,
  COVER_INSIDE_TILE,
  isWhereItBelongs,
  frameOf,
} from "../../../tests/components/picked-frame";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { ChapterVolume, SeriesBook } from "#lib/ipc/bindings.ts";
import { type CoverPath, coverUrl } from "#lib/library/cover-url.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import { columnsOf } from "#lib/virtual-grid/grid-keys.ts";

import { bookWords } from "./book-number-words.ts";
import SectionCoversHarness from "./SectionCoversHarness.svelte";
import { type PickKey, type SectionTile, volumeKey } from "./section-tiles";

const DESKTOP_WINDOW = { width: 1280, height: 800 } as const;
const ANDROID_PHONE_WINDOW = { width: 412, height: 915 } as const;
const PHONE_BOOKS_COLUMN = 380;
const COVERS_A_ROW_ON_A_PHONE_BOARD = 3;
const LARGEST_TEXT_SCALE = "2";
const BOOKS_COLUMN = 640;
const COVERS_A_ROW_ON_THE_BOARD = 6;
const GAP_NAME = "Volumes 5 and 6 are not in the folder";
const VOLUME_SEVEN_COVER =
  "thumb/v1/0190a3e4-0000-8000-8000-000000000007/1/1" as CoverPath;
const READ_MARK_SIZE = 24;
const READ_MARK_INSET = "6px";
const ANDROID_COVERS_ACROSS = "8px";
const ANDROID_COVERS_DOWN = "16px";
const ANDROID_READ_MARK_INSET = "4px";
const ANDROID_COVER_CORNER = "4px";
const READ_CHECK_SIZE = 14;
const ANDROID_READ_CHECK_SIZE = 16;
const ANDROID_OUTLINE = "rgb(115, 125, 117)";
const GAP_ICON_SIZE = 24;

function volume(
  first: number,
  reading: SeriesBook["reading"],
  cover: CoverPath | null = null,
): Extract<SectionTile, { kind: "book" }> {
  return {
    kind: "book",
    book: {
      id: `0190a3e4-0000-8000-8000-00000000000${String(first)}` as SeriesBook["id"],
      position: first,
      title: `v${String(first)}.cbz`,
      ownTitle: null,
      cover,
      addedAtMs: 0,
      reading,
      pageCount: 190,
      isBookmarked: false,
      isFirstPageBookmarked: false,
      isNew: false,
      file: { kind: "present" },
      kind: "volume",
      numbers: { first, last: first },
      volume: null,
      section: "volumes",
    },
  };
}

const TILES: readonly SectionTile[] = [
  volume(4, { state: "read" }),
  { kind: "gap", missing: { first: 5, last: 6 } },
  volume(7, { state: "started", page: 42 }, VOLUME_SEVEN_COVER),
];

function styleOf(element: Element | null): CSSStyleDeclaration {
  if (element === null) {
    throw new Error("the tile drew no such part");
  }
  return getComputedStyle(element);
}

type DrawnPlatform = "linux" | "ios" | "macos" | "android";

interface Screen {
  readonly window: { readonly width: number; readonly height: number };
  readonly booksColumn: number;
}

const DESKTOP_SCREEN: Screen = {
  window: DESKTOP_WINDOW,
  booksColumn: BOOKS_COLUMN,
};

const SCREENS = {
  linux: DESKTOP_SCREEN,
  ios: DESKTOP_SCREEN,
  macos: DESKTOP_SCREEN,
  android: { window: ANDROID_PHONE_WINDOW, booksColumn: PHONE_BOOKS_COLUMN },
} satisfies Record<DrawnPlatform, Screen>;

async function drawTiles(platform: DrawnPlatform = "linux"): Promise<{
  readonly list: HTMLElement;
  readonly gap: HTMLElement;
  readonly link: HTMLElement;
  readonly started: HTMLElement;
}> {
  const screen = SCREENS[platform];
  await page.viewport(screen.window.width, screen.window.height);
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await render(SectionCoversHarness, {
    tiles: TILES,
    width: screen.booksColumn,
  });
  return {
    list: page.getByRole("list", { name: "Volumes" }).element() as HTMLElement,
    gap: page.getByRole("img", { name: GAP_NAME }).element() as HTMLElement,
    link: page
      .getByRole("link", { name: "Volume 4 Read" })
      .element() as HTMLElement,
    started: page
      .getByRole("link", { name: "Volume 7 Page 42 of 190" })
      .element() as HTMLElement,
  };
}

beforeEach(async () => {
  mockConvertFileSrc("linux");
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
});

afterEach(() => {
  clearMocks();
  document.documentElement.style.removeProperty("--system-font-scale");
  document.documentElement.style.removeProperty("font-size");
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("fits six covers a row in the series page's books column", async () => {
  const { list } = await drawTiles();

  expect(columnsOf(list)).toBe(COVERS_A_ROW_ON_THE_BOARD);
});

test.each(["1", LARGEST_TEXT_SCALE])(
  "fits three covers a row on an Android phone at text scale %s",
  async (scale) => {
    document.documentElement.style.setProperty("--text-scale", scale);

    const { list } = await drawTiles("android");

    expect(columnsOf(list)).toBe(COVERS_A_ROW_ON_A_PHONE_BOARD);
  },
);

test("draws a missing run as a dashed muted box the size of a cover", async () => {
  const { gap, link } = await drawTiles();
  const box = styleOf(gap.firstElementChild);
  const cover = link.firstElementChild?.getBoundingClientRect();

  expect({
    edge: box.borderTopStyle,
    ink: box.borderTopColor,
    corner: box.borderTopLeftRadius,
    height: gap.firstElementChild?.getBoundingClientRect().height,
  }).toEqual({
    edge: "dashed",
    ink: resolvedColour("--secondary-text", "color"),
    corner: "14px",
    height: cover?.height,
  });
});

test("keeps a missing run out of the tab order", async () => {
  const { gap } = await drawTiles();

  expect([
    gap.tabIndex,
    gap.querySelectorAll("a, button, [tabindex]").length,
  ]).toEqual([-1, 0]);
});

test("names a volume and its reading under a plain cover", async () => {
  const { link } = await drawTiles();
  const [title, meta] = Array.from(
    link.lastElementChild?.children ?? [],
    (part) => getComputedStyle(part),
  );

  expect({
    corner: styleOf(link.firstElementChild).borderTopLeftRadius,
    title: [title?.fontSize, title?.fontWeight],
    meta: [meta?.fontSize, meta?.color],
  }).toEqual({
    corner: "14px",
    title: ["14px", "500"],
    meta: ["12px", resolvedColour("--secondary-text", "color")],
  });
});

test("shows how far a started volume is read", async () => {
  await drawTiles();

  await expect
    .element(page.getByRole("link", { name: "Volume 7 Page 42 of 190" }))
    .toBeVisible();
});

test("draws a volume's own cover", async () => {
  const { started } = await drawTiles();

  expect(started.querySelector("img")?.getAttribute("src")).toBe(
    coverUrl(VOLUME_SEVEN_COVER),
  );
});

test("draws a stand-in over a volume's own cover and names it by its stand-in in screenshot mode", async () => {
  followCorePlatform("linux");
  await render(SectionCoversHarness, {
    tiles: TILES,
    width: BOOKS_COLUMN,
    usesStandIns: true,
  });
  const started = page
    .getByRole("link", { name: "Book 7 Page 42 of 190" })
    .element();

  expect({
    picture: started.querySelector("img"),
    hasStandIn: started.querySelector(".bg-stand-in-pattern") !== null,
  }).toEqual({ picture: null, hasStandIn: true });
});

test("keeps the plain cover for a volume without one", async () => {
  const { link } = await drawTiles();

  expect(link.querySelector("img")).toBeNull();
});

test("marks a finished volume with a round check badge in its cover's corner", async () => {
  const { link } = await drawTiles();
  const mark = link.firstElementChild?.querySelector("[data-read-mark]");
  const style = styleOf(mark ?? null);

  expect({
    size: [
      mark?.getBoundingClientRect().width,
      mark?.getBoundingClientRect().height,
    ],
    isRound: Number.parseFloat(style.borderTopLeftRadius) >= READ_MARK_SIZE / 2,
    fill: style.backgroundColor,
    ink: style.color,
    top: style.insetBlockStart,
    end: style.insetInlineEnd,
    ring: style.boxShadow.includes(
      `${resolvedColour("--background", "color")} 0px 0px 0px 2px`,
    ),
    hidden: mark?.getAttribute("aria-hidden"),
  }).toEqual({
    size: [READ_MARK_SIZE, READ_MARK_SIZE],
    isRound: true,
    fill: resolvedColour("--primary", "backgroundColor"),
    ink: resolvedColour("--primary-foreground", "color"),
    top: READ_MARK_INSET,
    end: READ_MARK_INSET,
    ring: true,
    hidden: "true",
  });
});

test.each<["ios" | "macos", number]>([
  ["ios", 22],
  ["macos", 18],
])("sizes %s's read mark at its own measured %dpx", async (platform, size) => {
  const { link } = await drawTiles(platform);
  const mark = link.firstElementChild?.querySelector("[data-read-mark]");

  expect([
    mark?.getBoundingClientRect().width,
    mark?.getBoundingClientRect().height,
  ]).toEqual([size, size]);
});

test("leaves an unfinished volume without the check badge", async () => {
  const { started } = await drawTiles();

  expect(started.querySelector("[data-read-mark]")).toBeNull();
});

test("spaces an Android phone's covers 8px across and 16px down", async () => {
  const { list } = await drawTiles("android");
  const grid = getComputedStyle(list);

  expect([grid.columnGap, grid.rowGap]).toEqual([
    ANDROID_COVERS_ACROSS,
    ANDROID_COVERS_DOWN,
  ]);
});

test("names an Android volume in Material type under a flat cover", async () => {
  const { link } = await drawTiles("android");
  const cover = styleOf(link.firstElementChild);
  const [title, meta] = Array.from(
    link.lastElementChild?.children ?? [],
    (part) => getComputedStyle(part),
  );

  expect({
    corner: cover.borderTopLeftRadius,
    edge: cover.borderTopWidth,
    title: [
      title?.fontSize,
      title?.lineHeight,
      title?.fontWeight,
      title?.letterSpacing,
    ],
    meta: [
      meta?.fontSize,
      meta?.lineHeight,
      meta?.fontWeight,
      meta?.letterSpacing,
      meta?.color,
    ],
  }).toEqual({
    corner: ANDROID_COVER_CORNER,
    edge: "0px",
    title: ["14px", "20px", "400", "0.25px"],
    meta: [
      "12px",
      "16px",
      "400",
      "0.4px",
      resolvedColour("--secondary-text", "color"),
    ],
  });
});

test("rounds an Android missing run and focus outline to the cover's corner", async () => {
  const { gap, link } = await drawTiles("android");

  expect({
    cover: styleOf(link.firstElementChild).borderTopLeftRadius,
    gap: styleOf(gap.firstElementChild).borderTopLeftRadius,
    link: styleOf(link).borderTopLeftRadius,
  }).toEqual({
    cover: ANDROID_COVER_CORNER,
    gap: ANDROID_COVER_CORNER,
    link: ANDROID_COVER_CORNER,
  });
});

test("edges an Android missing run with a 1px dashed Material outline", async () => {
  const { gap } = await drawTiles("android");
  const box = styleOf(gap.firstElementChild);

  expect([box.borderTopWidth, box.borderTopStyle, box.borderTopColor]).toEqual([
    "1px",
    "dashed",
    ANDROID_OUTLINE,
  ]);
});

test.each<[DrawnPlatform, string]>([
  ["linux", "lucide/folder-search.svg"],
  ["macos", "lucide/folder-search.svg"],
  ["ios", "lucide/light/folder-search.svg"],
  ["android", "material-symbols/folder_eye.svg"],
])(
  "draws %s's folder search icon in a missing run at 24px",
  async (platform, artwork) => {
    const { gap } = await drawTiles(platform);
    const icon = gap.querySelector('[data-icon="folder-search"]');

    expect({
      artwork: styleOf(icon).maskImage,
      size: [
        icon?.getBoundingClientRect().width,
        icon?.getBoundingClientRect().height,
      ],
    }).toEqual({
      artwork: expect.stringContaining(drawnAs(artwork)) as unknown,
      size: [GAP_ICON_SIZE, GAP_ICON_SIZE],
    });
  },
);

test("marks a finished Android volume with an accent circle at its cover's top start", async () => {
  const { link } = await drawTiles("android");
  const mark = link.firstElementChild?.querySelector("[data-read-mark]");
  const style = styleOf(mark ?? null);

  expect({
    size: [
      mark?.getBoundingClientRect().width,
      mark?.getBoundingClientRect().height,
    ],
    isRound: Number.parseFloat(style.borderTopLeftRadius) >= READ_MARK_SIZE / 2,
    fill: style.backgroundColor,
    ink: style.color,
    top: style.insetBlockStart,
    start: style.insetInlineStart,
    ring: style.boxShadow,
  }).toEqual({
    size: [READ_MARK_SIZE, READ_MARK_SIZE],
    isRound: true,
    fill: resolvedColour("--primary", "backgroundColor"),
    ink: resolvedColour("--primary-foreground", "color"),
    top: ANDROID_READ_MARK_INSET,
    start: ANDROID_READ_MARK_INSET,
    ring: "none",
  });
});

test.each<[DrawnPlatform, number]>([
  ["linux", READ_CHECK_SIZE],
  ["ios", READ_CHECK_SIZE],
  ["macos", READ_CHECK_SIZE],
  ["android", ANDROID_READ_CHECK_SIZE],
])(
  "draws the shared check icon inside %s's read mark at %dpx",
  async (platform, size) => {
    const { link } = await drawTiles(platform);
    const check = link.querySelector('[data-read-mark] [data-icon="check"]');

    expect([
      check?.getBoundingClientRect().width,
      check?.getBoundingClientRect().height,
    ]).toEqual([size, size]);
  },
);

function captionOf(link: HTMLElement): {
  readonly title: DOMRect;
  readonly meta: DOMRect;
} {
  const [title, meta] = Array.from(link.lastElementChild?.children ?? []);
  if (title === undefined || meta === undefined) {
    throw new Error("the tile drew no title and line");
  }
  return {
    title: title.getBoundingClientRect(),
    meta: meta.getBoundingClientRect(),
  };
}

function coverOf(link: Element): DOMRect {
  const cover = link.firstElementChild;
  if (cover === null) {
    throw new Error("the tile drew no cover");
  }
  return cover.getBoundingClientRect();
}

function newBadgeIn(link: Element): HTMLElement {
  const badge = link.querySelector<HTMLElement>(
    ":scope > span:first-child > [data-slot='badge']",
  );
  if (badge === null) {
    throw new Error("the tile drew no New badge over its cover");
  }
  return badge;
}

test("lines up the titles of a started and an unstarted volume on an Android phone", async () => {
  const { link, started } = await drawTiles("android");

  expect(captionOf(link).title.top - coverOf(link).bottom).toBe(
    captionOf(started).title.top - coverOf(started).bottom,
  );
});

test("puts a started volume's bar 8px under its cover and its title 8px under the bar on an Android phone", async () => {
  const { started } = await drawTiles("android");
  const bar = started.querySelector("[role=progressbar]");
  if (bar === null) {
    throw new Error("the started volume drew no bar");
  }

  const { top, bottom } = bar.getBoundingClientRect();

  expect([
    top - coverOf(started).bottom,
    captionOf(started).title.top - bottom,
  ]).toEqual([8, 8]);
});

test("leaves 4px between a volume's title and its line on an Android phone", async () => {
  const { link } = await drawTiles("android");

  const { title, meta } = captionOf(link);

  expect(meta.top - title.bottom).toBe(4);
});

test("keeps a desktop volume's title right under its cover", async () => {
  const { link } = await drawTiles();

  expect(captionOf(link).title.top - coverOf(link).bottom).toBe(6);
});

/** Android's web view grows only the type at a larger font size, which the app's own text scale draws the same way here, since a desktop browser ignores `text-size-adjust`. */
function zoomText(scale: number): void {
  document.documentElement.style.setProperty("--text-scale", String(scale));
}

function chapterVolume(
  volumeNumber: number,
  counts: ChapterVolume | undefined,
): SectionTile {
  const chapter = volume(volumeNumber, { state: "notStarted" });
  return {
    kind: "volume",
    volume: volumeNumber,
    chapters: [chapter.book],
    counts,
    places: { first: volumeNumber, last: volumeNumber },
  };
}

const RECENT_VOLUME = volume(1, { state: "read" });
const NEW_VOLUME: SectionTile = {
  ...RECENT_VOLUME,
  book: { ...RECENT_VOLUME.book, isNew: true, isBookmarked: true },
};
const RECENT_SPECIAL = volume(3, { state: "notStarted" });
const NEW_SPECIAL: SectionTile = {
  ...RECENT_SPECIAL,
  book: {
    ...RECENT_SPECIAL.book,
    title: "A winter special",
    kind: "special",
    section: "specials",
    numbers: null,
    isNew: true,
  },
};

test.each([1, 2])(
  "shows New on individual Android phone covers at %sx text and names the covered books",
  async (scale) => {
    await page.viewport(
      ANDROID_PHONE_WINDOW.width,
      ANDROID_PHONE_WINDOW.height,
    );
    followCorePlatform("android");
    zoomText(scale);
    const chapter = volume(4, { state: "notStarted" }).book;
    await render(SectionCoversHarness, {
      tiles: [
        NEW_VOLUME,
        volume(2, { state: "read" }),
        NEW_SPECIAL,
        {
          kind: "volume",
          volume: 4,
          chapters: [{ ...chapter, kind: "chapter", volume: 4, isNew: true }],
          counts: undefined,
          places: { first: 4, last: 4 },
        },
      ],
      width: PHONE_BOOKS_COLUMN,
    });

    for (const name of [
      "Volume 1 New Bookmarked Read",
      "A winter special New Unread · 190 pages",
    ]) {
      const link = page.getByRole("link", { name, exact: true });
      await expect.element(link).toBeVisible();
      const badge = newBadgeIn(link.element());
      await expect.element(badge).toBeVisible();
      expect(badge.textContent).toBe("New");
      const chip = badge.getBoundingClientRect();
      const art = coverOf(link.element());
      expect(chip.left).toBeGreaterThanOrEqual(art.left);
      expect(chip.right).toBeLessThanOrEqual(art.right);
      expect(chip.top).toBeGreaterThanOrEqual(art.top);
      expect(chip.bottom).toBeLessThanOrEqual(art.bottom);
      expect(badge.scrollHeight).toBeLessThanOrEqual(badge.clientHeight);
    }
    const read = page.getByRole("link", {
      name: "Volume 1 New Bookmarked Read",
      exact: true,
    });
    const check = read.element().querySelector("[data-read-mark]");
    const badge = newBadgeIn(read.element());
    expect(check).not.toBeNull();
    expect(badge.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      check?.getBoundingClientRect().bottom ?? 0,
    );
    const expired = page.getByRole("link", {
      name: "Volume 2 Read",
      exact: true,
    });
    await expect.element(expired).toBeVisible();
    expect(read.element().getBoundingClientRect().height).toBe(
      expired.element().getBoundingClientRect().height,
    );
    const aggregate = page.getByRole("link", { name: "Volume 4", exact: true });
    await expect.element(aggregate).toBeVisible();
    for (const link of [expired, aggregate]) {
      await expect.element(link.getByText("New")).not.toBeInTheDocument();
    }
  },
);

test("says how many pages a special has on an Android phone, read or not, and leaves volumes and a started special as they are", async () => {
  await page.viewport(ANDROID_PHONE_WINDOW.width, ANDROID_PHONE_WINDOW.height);
  followCorePlatform("android");
  const special = (title: string, shape: Partial<SeriesBook>): SectionTile => ({
    kind: "book",
    book: {
      ...volume(9, { state: "notStarted" }).book,
      id: title as SeriesBook["id"],
      title,
      kind: "special",
      section: "specials",
      numbers: null,
      ...shape,
    },
  });

  await render(SectionCoversHarness, {
    tiles: [
      special("Winter", { reading: { state: "read" }, pageCount: 32 }),
      special("Summer", { pageCount: 96 }),
      special("Autumn", {
        reading: { state: "started", page: 4 },
        pageCount: 24,
      }),
      special("Spring", { pageCount: null }),
      volume(2, { state: "read" }),
    ],
    width: PHONE_BOOKS_COLUMN,
  });

  for (const name of [
    "Winter Read · 32 pages",
    "Summer Unread · 96 pages",
    "Autumn Page 4 of 24",
    "Spring Unread",
    "Volume 2 Read",
  ]) {
    await expect
      .element(page.getByRole("link", { name, exact: true }))
      .toBeVisible();
  }
});

test("keeps New and Just read visible together on an Android phone cover", async () => {
  await page.viewport(ANDROID_PHONE_WINDOW.width, ANDROID_PHONE_WINDOW.height);
  followCorePlatform("android");
  await render(SectionCoversHarness, {
    tiles: [NEW_VOLUME],
    width: PHONE_BOOKS_COLUMN,
    justRead: RECENT_VOLUME.book.id,
  });

  const link = page.getByRole("link", {
    name: "Volume 1 New Bookmarked Read just now · 190 pages",
    exact: true,
  });
  await expect.element(link).toBeVisible();
  await expect.element(newBadgeIn(link.element())).toBeVisible();
  await expect
    .element(link.getByText("Just read", { exact: true }))
    .toBeVisible();
});

test.each([
  ["ios", "phone", SCREENS.android],
  ["android", "desktop", DESKTOP_SCREEN],
  ["linux", "desktop", DESKTOP_SCREEN],
] as const)(
  "keeps the %s %s cover caption of a newly discovered book",
  async (platform, _size, screen) => {
    await page.viewport(screen.window.width, screen.window.height);
    followCorePlatform(platform);
    await render(SectionCoversHarness, {
      tiles: [NEW_VOLUME, NEW_SPECIAL],
      width: screen.booksColumn,
    });

    for (const name of ["Volume 1 Read", "A winter special Unread"]) {
      const link = page.getByRole("link", { name, exact: true });
      await expect.element(link).toBeVisible();
      await expect
        .element(link.getByText("New", { exact: true }))
        .not.toBeInTheDocument();
    }
  },
);

async function drawPicking(tiles: readonly SectionTile[]): Promise<{
  readonly list: HTMLElement;
  readonly selection: Selection<PickKey>;
}> {
  await page.viewport(ANDROID_PHONE_WINDOW.width, ANDROID_PHONE_WINDOW.height);
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const selection = new Selection<PickKey>();
  selection.begin();
  await render(SectionCoversHarness, {
    tiles,
    width: PHONE_BOOKS_COLUMN,
    selection,
  });
  return {
    list: page.getByRole("list", { name: "Volumes" }).element() as HTMLElement,
    selection,
  };
}

function keyOf(tile: SectionTile): PickKey {
  if (tile.kind === "book") {
    return tile.book.id;
  }
  if (tile.kind === "volume") {
    return volumeKey(tile.volume);
  }
  throw new Error("a gap cannot be picked");
}

async function pickAll(
  list: HTMLElement,
  selection: Selection<PickKey>,
  tiles: readonly SectionTile[],
): Promise<HTMLElement[]> {
  for (const tile of tiles) {
    selection.toggle(keyOf(tile));
  }
  await expect
    .poll(() => list.querySelectorAll('[aria-checked="true"]').length)
    .toBe(tiles.length);
  return [...list.querySelectorAll<HTMLElement>('[aria-checked="true"]')];
}

const STARTED_VOLUMES = [1, 2, 3, 4].map((first) =>
  volume(first, { state: "started", page: 42 }),
);

test.each([1, 1.3, 2])(
  "leaves the whole gap across and down between chosen Android volumes at %sx text",
  async (scale) => {
    zoomText(scale);
    const { list, selection } = await drawPicking(STARTED_VOLUMES);
    const grid = getComputedStyle(list);
    const [first, second, , below] = (
      await pickAll(list, selection, STARTED_VOLUMES)
    ).map(frameOf);

    expect(Math.round((second?.left ?? 0) - (first?.right ?? 0))).toBe(
      Math.round(Number.parseFloat(grid.columnGap)),
    );
    expect(Math.round((below?.top ?? 0) - (first?.bottom ?? 0))).toBe(
      Math.round(Number.parseFloat(grid.rowGap)),
    );
  },
);

test("moves nothing but a chosen Android volume's cover, 2px in at its sides and top, and lifts its words with it", async () => {
  const { list, selection } = await drawPicking(STARTED_VOLUMES);
  const before = boxesUnder(list);

  const [chosen] = await pickAll(list, selection, STARTED_VOLUMES.slice(0, 1));
  if (chosen === undefined) {
    throw new Error("no volume is chosen");
  }
  const cover = chosen.querySelector(":scope > span");
  const moved = [...boxesUnder(list)].filter(
    ([element, box]) =>
      element !== chosen &&
      cover?.contains(element) !== true &&
      !isWhereItBelongs(chosen.contains(element), before.get(element), box),
  );
  const was = (cover === null ? undefined : before.get(cover)) ?? [];
  const now = cover?.getBoundingClientRect();
  const frame = frameOf(chosen);
  const link = chosen.getBoundingClientRect();

  expect(moved.map(([element]) => element.outerHTML.slice(0, 60))).toEqual([]);
  expect(
    [now?.left, now?.top, now?.width].map((side) => Math.round(side ?? 0)),
  ).toEqual(
    [
      (was[0] ?? 0) + COVER_INSIDE_TILE,
      (was[1] ?? 0) + COVER_INSIDE_TILE,
      (was[2] ?? 0) - 2 * COVER_INSIDE_TILE,
    ].map(Math.round),
  );
  expect(
    [
      link.left - frame.left,
      frame.right - link.right,
      link.top - frame.top,
      frame.bottom - link.bottom,
    ].map((gap) => Math.abs(Math.round(gap))),
  ).toEqual([0, 0, 0, 0]);
});

test("ends chosen Android volumes' frames on one line when only some have a counts line", async () => {
  const tiles = [
    chapterVolume(1, undefined),
    chapterVolume(2, {
      volume: 2,
      bookCount: 3,
      readCount: 1,
      startedCount: 1,
    }),
    chapterVolume(3, undefined),
  ];
  const { list, selection } = await drawPicking(tiles);

  const chosen = await pickAll(list, selection, tiles);

  expect(
    new Set(chosen.map((tile) => Math.round(frameOf(tile).bottom))).size,
  ).toBe(1);
});

function awayVolume(first: number): SectionTile {
  const tile = volume(first, { state: "read" });
  return { ...tile, book: { ...tile.book, file: { kind: "notConnected" } } };
}

async function drawAwayTiles(
  platform: "android" | "ios" | "linux",
  window: { readonly width: number; readonly height: number },
  booksColumn: number,
): Promise<{ readonly said: string[]; readonly tile: HTMLElement }> {
  await page.viewport(window.width, window.height);
  followCorePlatform(platform);
  const said: string[] = [];
  await render(SectionCoversHarness, {
    tiles: [awayVolume(1), awayVolume(2), awayVolume(3)],
    width: booksColumn,
    onNotConnected: (book: SeriesBook) => said.push(bookWords(book)),
  });
  const tile = page
    .getByRole("list", { name: "Volumes" })
    .getByRole("listitem")
    .first()
    .element() as HTMLElement;
  return { said, tile };
}

for (const [where, window, booksColumn] of [
  ["an Android phone", ANDROID_PHONE_WINDOW, PHONE_BOOKS_COLUMN],
  ["an Android tablet", { width: 900, height: 1200 }, 868],
] as const) {
  test(`keeps a volume that isn't connected from opening on ${where}`, async () => {
    const { said, tile } = await drawAwayTiles("android", window, booksColumn);
    const opener = page.getByRole("button", {
      name: "Volume 1 Read Not connected",
    });

    await opener.click();

    expect({
      said,
      opener: opener.element().tagName,
      readerLinks: tile.querySelectorAll('a[href^="/read/"]').length,
    }).toEqual({
      said: ["Volume 1"],
      opener: "BUTTON",
      readerLinks: 0,
    });
  });
}

function drawnOpacity(element: Element, within: Element): number {
  let opacity = 1;
  for (
    let at: Element | null = element;
    at !== null && at !== within.parentElement;
    at = at.parentElement
  ) {
    opacity *= Number(getComputedStyle(at).opacity);
  }
  return opacity;
}

function alphaOf(colour: string): number {
  const channels = /\(([^)]*)\)/.exec(colour)?.[1]?.split(/[\s,/]+/) ?? [];
  return channels.length === 4 ? Number(channels[3]) : 1;
}

test("dims a volume that isn't connected to 45% and keeps its read check whole on an Android phone", async () => {
  const { tile } = await drawAwayTiles(
    "android",
    ANDROID_PHONE_WINDOW,
    PHONE_BOOKS_COLUMN,
  );
  const cover = tile.querySelector("[data-pickable-link] > span");
  const check = tile.querySelector("[data-read-mark]");
  if (cover === null || check === null) {
    throw new Error("the tile draws no cover or no read check");
  }

  expect({
    cover:
      alphaOf(getComputedStyle(cover).backgroundColor) *
      drawnOpacity(cover, tile),
    check: drawnOpacity(check, tile),
  }).toEqual({ cover: 0.45, check: 1 });
});

for (const key of ["Enter", "Space"] as const) {
  test(`says why a volume that isn't connected won't open on ${key} on an Android phone`, async () => {
    const { said } = await drawAwayTiles(
      "android",
      ANDROID_PHONE_WINDOW,
      PHONE_BOOKS_COLUMN,
    );
    (
      page
        .getByRole("button", { name: "Volume 1 Read Not connected" })
        .element() as HTMLElement
    ).focus();

    await userEvent.keyboard(`{${key}}`);

    expect({
      said,
      picking: page.getByRole("checkbox").elements().length,
    }).toEqual({ said: ["Volume 1"], picking: 0 });
  });
}

for (const [where, window] of [
  ["a 360 px Android phone", { width: 360, height: 800 }],
  ["an Android phone at the largest text", ANDROID_PHONE_WINDOW],
] as const) {
  test(`keeps a volume's Not connected tag inside its tile on ${where}`, async () => {
    if (window === ANDROID_PHONE_WINDOW) {
      document.documentElement.style.setProperty(
        "--text-scale",
        LARGEST_TEXT_SCALE,
      );
    }
    const { tile } = await drawAwayTiles("android", window, window.width - 32);
    const tag = tile.querySelector('[data-slot="not-connected-tag"]');
    const tileBox = tile.getBoundingClientRect();
    const tagBox = tag?.getBoundingClientRect();

    expect(tagBox?.right).toBeLessThanOrEqual(tileBox.right + 0.5);
  });
}

for (const [where, window] of [
  ["an iPhone", { width: 390, height: 844 }],
  ["an iPad", { width: 1180, height: 820 }],
] as const) {
  test(`dims and tags a volume that isn't connected and says why it won't open on ${where}`, async () => {
    const { said, tile } = await drawAwayTiles(
      "ios",
      window,
      window.width - 32,
    );
    const cover = tile.querySelector("[data-pickable-link] > span");
    const check = tile.querySelector("[data-read-mark]");
    const tag = tile.querySelector('[data-slot="not-connected-tag"]');
    if (cover === null || check === null || tag === null) {
      throw new Error("the tile draws no cover, read check or tag");
    }

    await page
      .getByRole("button", { name: "Volume 1 Read Not connected" })
      .click();

    expect({
      said,
      links: tile.querySelectorAll("a").length,
      cover:
        alphaOf(getComputedStyle(cover).backgroundColor) *
        drawnOpacity(cover, tile),
      check: drawnOpacity(check, tile),
      isTagInside:
        tag.getBoundingClientRect().right <=
        tile.getBoundingClientRect().right + 0.5,
    }).toEqual({
      said: ["Volume 1"],
      links: 0,
      cover: 0.45,
      check: 1,
      isTagInside: true,
    });
  });
}

test("keeps the pick mark of a volume that isn't connected whole on an iPhone", async () => {
  await page.viewport(390, 844);
  followCorePlatform("ios");
  const selection = new Selection<PickKey>();
  selection.begin();
  await render(SectionCoversHarness, {
    tiles: [awayVolume(1)],
    width: 358,
    selection,
    onNotConnected: () => undefined,
  });
  const box = page.getByRole("checkbox", { name: "Volume 1" });
  await expect.element(box).toBeVisible();
  const mark = box.element().querySelector('[data-slot="selection-mark"]');
  if (mark === null) {
    throw new Error("the tile draws no pick mark");
  }

  expect(drawnOpacity(mark, box.element())).toBe(1);
});

test("keeps opening a volume that isn't connected on a desktop", async () => {
  const { said, tile } = await drawAwayTiles(
    "linux",
    DESKTOP_WINDOW,
    DESKTOP_WINDOW.width - 32,
  );

  expect({
    said,
    opens: tile.querySelector("a")?.getAttribute("role") ?? "link",
    tags: tile.querySelectorAll('[data-slot="not-connected-tag"]').length,
    cover: styleOf(tile.querySelector("[data-pickable-link] > span")).opacity,
  }).toEqual({ said: [], opens: "link", tags: 0, cover: "1" });
});

async function justReadCaptionOn(
  platform: Parameters<typeof followCorePlatform>[0],
  screen: Screen,
) {
  await page.viewport(screen.window.width, screen.window.height);
  followCorePlatform(platform);
  await render(SectionCoversHarness, {
    tiles: [RECENT_VOLUME],
    width: screen.booksColumn,
    justRead: RECENT_VOLUME.book.id,
  });
  const caption = page.getByText(/^Read just now · /);
  await expect.element(caption).toBeVisible();
  const style = getComputedStyle(caption.element());
  return [
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
  ];
}

test("tracks the caption of the volume just read 0.4px on an Android phone, as the other tile captions", async () => {
  expect(await justReadCaptionOn("android", SCREENS.android)).toEqual([
    "12px",
    "16px",
    "400",
    "0.4px",
  ]);
});
