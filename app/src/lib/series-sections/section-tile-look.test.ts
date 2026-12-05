import { clearMocks, mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { type CoverPath, coverUrl } from "#lib/library/cover-url.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import { columnsOf } from "#lib/virtual-grid/grid-keys.ts";

import SectionCoversHarness from "./SectionCoversHarness.svelte";
import type { PickKey, SectionTile } from "./section-tiles";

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
): SectionTile {
  return {
    kind: "book",
    book: {
      id: `0190a3e4-0000-8000-8000-00000000000${String(first)}` as SeriesBook["id"],
      position: first,
      title: `v${String(first)}.cbz`,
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
    corner: "6px",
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
    corner: "6px",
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

test("draws a stand-in over a volume's own cover in screenshot mode", async () => {
  followCorePlatform("linux");
  await render(SectionCoversHarness, {
    tiles: TILES,
    width: BOOKS_COLUMN,
    usesStandIns: true,
  });
  const started = page
    .getByRole("link", { name: "Volume 7 Page 42 of 190" })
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
      artwork: expect.stringContaining(artwork) as unknown,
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

function coverOf(link: HTMLElement): DOMRect {
  const cover = link.firstElementChild;
  if (cover === null) {
    throw new Error("the tile drew no cover");
  }
  return cover.getBoundingClientRect();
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

const PICKED_INSET = 4;

function frameOf(tile: Element): DOMRect {
  const frame = getComputedStyle(tile, "::before");
  const box = tile.getBoundingClientRect();
  return new DOMRect(
    box.left + Number.parseFloat(frame.left),
    box.top + Number.parseFloat(frame.top),
    Number.parseFloat(frame.width),
    Number.parseFloat(frame.height),
  );
}

async function chooseVolumes(count: number): Promise<{
  readonly list: HTMLElement;
  readonly tiles: readonly HTMLElement[];
}> {
  await page.viewport(ANDROID_PHONE_WINDOW.width, ANDROID_PHONE_WINDOW.height);
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const volumes = Array.from({ length: count }, (_, index) =>
    volume(index + 1, { state: "started", page: 42 }),
  );
  const selection = new Selection<PickKey>();
  selection.begin();
  for (const one of volumes) {
    if (one.kind === "book") {
      selection.toggle(one.book.id);
    }
  }
  await render(SectionCoversHarness, {
    tiles: volumes,
    width: PHONE_BOOKS_COLUMN,
    selection,
  });
  const list = page
    .getByRole("list", { name: "Volumes" })
    .element() as HTMLElement;
  return {
    list,
    tiles: [...list.querySelectorAll<HTMLElement>('[aria-checked="true"]')],
  };
}

test("leaves an Android phone's own gaps between chosen volumes, across and down", async () => {
  const { list, tiles } = await chooseVolumes(4);
  const grid = getComputedStyle(list);
  const [first, second, , below] = tiles.map(frameOf);

  expect(Math.round((second?.left ?? 0) - (first?.right ?? 0))).toBe(
    Number.parseFloat(grid.columnGap),
  );
  expect(Math.round((below?.top ?? 0) - (first?.bottom ?? 0))).toBe(
    Number.parseFloat(grid.rowGap),
  );
});

test("draws a chosen Android volume's cover, bar and words 4px inside its frame", async () => {
  const { tiles } = await chooseVolumes(1);
  const [tile] = tiles;
  if (tile === undefined) {
    throw new Error("no volume is chosen");
  }
  const frame = frameOf(tile);
  const cover = tile.querySelector(":scope > span")?.getBoundingClientRect();
  const parts = [
    ...tile.querySelectorAll('[role="progressbar"]'),
    ...tile.querySelectorAll(":scope > span:last-child > span"),
  ].map((part) => {
    const box = part.getBoundingClientRect();
    const style = getComputedStyle(part);
    return {
      left: box.left + Number.parseFloat(style.paddingLeft),
      right: box.right - Number.parseFloat(style.paddingRight),
    };
  });

  expect(
    [
      (cover?.left ?? 0) - frame.left,
      frame.right - (cover?.right ?? 0),
      (cover?.top ?? 0) - frame.top,
    ].map(Math.round),
  ).toEqual([PICKED_INSET, PICKED_INSET, PICKED_INSET]);
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) {
    expect(
      [part.left - frame.left, frame.right - part.right].map(Math.round),
    ).toEqual([PICKED_INSET, PICKED_INSET]);
  }
});
