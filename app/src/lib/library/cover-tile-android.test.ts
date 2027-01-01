import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  commands,
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
  type LibrarySeries,
  type OnCovers,
} from "#lib/ipc/bindings.ts";
import { type Contrast, followDisplayModes } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { compositedContrast } from "../../../tests/components/contrast-ratio";
import {
  boxesUnder,
  COVER_INSIDE_TILE,
  isWhereItBelongs,
  frameOf,
} from "../../../tests/components/picked-frame";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { CoverPath } from "./cover-url";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import SelectingCoversHarness from "./SelectingCoversHarness.svelte";

const PHONE = { width: 390, height: 844 };
const LIGHT_ACCENT = "rgb(50, 106, 77)";
const LIGHT_ON_ACCENT = "rgb(230, 255, 237)";
const DARK_ACCENT = "rgb(120, 217, 159)";
const CLEAR = "rgba(0, 0, 0, 0)";
const FRAME_CORNER = "8px";
const SUBPIXEL = 0.5;
const ICON_CONTRAST = 3;
/** The width of words only a screen reader reads. */
const HEARD_ONLY = 1;

const SHORT_TITLES = ["Harbour Lights", "Salt Roads"] as const;
const ONE_LINE = "Reef";
const TWO_LINES = "The Complete Collected Harbour Lights Omnibus";

async function seriesNamed(
  titles: readonly string[],
): Promise<readonly LibrarySeries[]> {
  mockIPC(() => ({
    series: titles.map((title, index) => ({
      id: `0190a3e4-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
      title,
      bookCount: 4,
      unreadCount: 3,
      cover: `thumb/v1/0190a3e4-0000-8000-8000-${String(index).padStart(12, "0")}/1/1`,
      language: "ja",
      hasDownloads: false,
      isConnected: true,
    })),
    next: null,
  }));
  const listed = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  if (listed.status !== "ok") {
    throw new Error("the backend listed no series");
  }
  return listed.data.series;
}

const WITH_COUNTS = {
  ...DEFAULT_LIBRARY_VIEW.onCovers,
  showsVolumeAndChapterCounts: true,
};

interface Choosing {
  readonly titles?: readonly string[];
  readonly picks?: readonly number[];
  readonly onCovers?: OnCovers;
  readonly stacks?: boolean;
  readonly perRow?: number;
}

async function choosingIn(
  display: LibraryDisplay,
  {
    titles = SHORT_TITLES,
    picks = [0],
    onCovers = DEFAULT_LIBRARY_VIEW.onCovers,
    stacks = DEFAULT_LIBRARY_VIEW.stacksSeriesCovers,
    perRow = DEFAULT_LIBRARY_VIEW.coversPerRow.phone,
  }: Choosing = {},
): Promise<{
  root: HTMLElement;
  selection: Selection<SeriesId>;
  series: readonly LibrarySeries[];
}> {
  const series = await seriesNamed(titles);
  const selection = new Selection<SeriesId>();
  selection.begin();
  for (const index of picks) {
    const one = series[index];
    if (one !== undefined) {
      selection.toggle(one.id);
    }
  }
  const screen = await render(SelectingCoversHarness, {
    selection,
    series,
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: {
      ...DEFAULT_LIBRARY_VIEW,
      display,
      onCovers,
      stacksSeriesCovers: stacks,
      fitsCoversToWidth: false,
      coversPerRow: { ...DEFAULT_LIBRARY_VIEW.coversPerRow, phone: perRow },
    },
    usesStandIns: false,
  });
  await vi.waitFor(() => {
    if (
      screen.container.querySelectorAll('[aria-checked="true"]').length !==
      picks.length
    ) {
      throw new Error("the series are not chosen yet");
    }
  });
  return { root: screen.container, selection, series };
}

async function choosing(
  display: LibraryDisplay,
  onCovers: OnCovers = DEFAULT_LIBRARY_VIEW.onCovers,
): Promise<HTMLElement> {
  return (await choosingIn(display, { onCovers })).root;
}

function tilesIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[aria-checked]")];
}

function gridOf(root: HTMLElement): CSSStyleDeclaration {
  let track = root.querySelector("[data-series-id]")?.parentElement;
  while (track && getComputedStyle(track).display !== "grid") {
    track = track.parentElement;
  }
  if (!track) {
    throw new Error("the covers drew no grid");
  }
  return getComputedStyle(track);
}

function tileOf(root: HTMLElement, state: "true" | "false"): HTMLElement {
  const tile = root.querySelector<HTMLElement>(`[aria-checked="${state}"]`);
  if (tile === null) {
    throw new Error(`no tile has aria-checked ${state}`);
  }
  return tile;
}

function coverOfBox(tile: HTMLElement): HTMLElement {
  const cover = tile.querySelector<HTMLElement>(".aspect-cover");
  if (cover === null) {
    throw new Error("the tile drew no cover");
  }
  return cover;
}

function coverOf(tile: HTMLElement): HTMLElement {
  const cover = tile.querySelector("img")?.parentElement;
  if (!(cover instanceof HTMLElement)) {
    throw new Error("the tile drew no cover");
  }
  return cover;
}

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
});

afterEach(() => {
  clearMocks();
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each<LibraryDisplay>(["grid", "compact", "covers", "list"])(
  "draws no check mark on an Android phone's %s while choosing",
  async (display) => {
    const root = await choosing(display);

    expect(root.querySelectorAll('[data-slot="selection-mark"]')).toHaveLength(
      0,
    );
  },
);

/** Android's web view grows only the type at a larger font size, which the app's own text scale draws the same way here, since a desktop browser ignores `text-size-adjust`. */
function zoomText(scale: number): void {
  document.documentElement.style.setProperty("--text-scale", String(scale));
}

function linesOf(title: Element | null | undefined): number {
  if (!(title instanceof HTMLElement)) {
    return 0;
  }
  return Math.round(
    title.getBoundingClientRect().height /
      Number.parseFloat(getComputedStyle(title).lineHeight),
  );
}

async function chosenCount(root: HTMLElement, count: number): Promise<void> {
  await vi.waitFor(() => {
    if (root.querySelectorAll('[aria-checked="true"]').length !== count) {
      throw new Error("the series are not chosen yet");
    }
  });
}

const TEXT_SCALES = [1, 1.3, 2] as const;
const HALF_A_PIXEL = 0.5;
const WORDS_ROOM_IN_FRAME = 16;

test.each<[LibraryDisplay, boolean, number]>([
  ["grid", true, 3],
  ["grid", false, 3],
  ["grid", true, 2],
  ["grid", true, 4],
  ["compact", true, 3],
  ["compact", false, 3],
])(
  "frames a chosen Android %s tile (stacks %s, %i a row) on its own edges, its cover 2px inside",
  async (display, stacks, perRow) => {
    const { root } = await choosingIn(display, {
      titles: [ONE_LINE, TWO_LINES],
      stacks,
      perRow,
    });
    const chosen = tileOf(root, "true");
    const frame = frameOf(chosen);
    const link = chosen.getBoundingClientRect();
    const cover = coverOf(chosen).getBoundingClientRect();
    const beside = coverOf(tileOf(root, "false")).getBoundingClientRect();
    const fill = getComputedStyle(chosen, "::before");

    expect([fill.backgroundColor, fill.borderTopLeftRadius]).toEqual([
      LIGHT_ACCENT,
      FRAME_CORNER,
    ]);

    expect(
      [
        link.left - frame.left,
        frame.right - link.right,
        beside.top - frame.top,
        frame.bottom - link.bottom,
      ].map((gap) => Math.abs(Math.round(gap))),
    ).toEqual([0, 0, 0, 0]);
    expect(
      [
        cover.left - link.left,
        link.right - cover.right,
        cover.top - beside.top,
      ].map(Math.round),
    ).toEqual([COVER_INSIDE_TILE, COVER_INSIDE_TILE, COVER_INSIDE_TILE]);
  },
);

test("rings a chosen compact Android cover evenly when no progress bar is under it", async () => {
  const tile = tileOf(
    await choosing("compact", {
      ...DEFAULT_LIBRARY_VIEW.onCovers,
      showsReadingProgress: false,
    }),
    "true",
  );
  const frame = frameOf(tile);
  const cover = coverOf(tile).getBoundingClientRect();
  const ring = COVER_INSIDE_TILE;

  expect(
    [
      cover.left - frame.left,
      frame.right - cover.right,
      cover.top - frame.top,
      frame.bottom - cover.bottom,
    ].map(Math.round),
  ).toEqual([ring, ring, ring, ring]);
});

test("keeps a chosen Android cover's 2:3 shape", async () => {
  const cover = coverOf(tileOf(await choosing("grid"), "true"));
  const { width, height } = cover.getBoundingClientRect();

  expect(height / width).toBeCloseTo(3 / 2, 1);
});

test.each(TEXT_SCALES)(
  "leaves the whole column gap and row gap between chosen Android neighbours at %sx text",
  async (scale) => {
    zoomText(scale);
    const { root } = await choosingIn("grid", {
      titles: ["Harbour Lights", "Salt Roads", "Tide", "Gulls"],
      picks: [0, 1, 2, 3],
      stacks: false,
      perRow: 3,
    });
    const grid = gridOf(root);
    const columns = grid.gridTemplateColumns.split(" ").length;
    const frames = tilesIn(root).map(frameOf);
    const [first, second] = frames;
    const below = frames[columns];

    expect(Math.round((second?.left ?? 0) - (first?.right ?? 0))).toBe(
      Math.round(Number.parseFloat(grid.columnGap)),
    );
    expect(Math.round((below?.top ?? 0) - (first?.bottom ?? 0))).toBe(
      Math.round(Number.parseFloat(grid.rowGap)),
    );
    expect(
      Math.round((second?.left ?? 0) - (first?.right ?? 0)),
    ).toBeGreaterThan(0);
    expect(
      Math.round((below?.top ?? 0) - (first?.bottom ?? 0)),
    ).toBeGreaterThan(0);
  },
);

test("adds the stack's room to the gap below a chosen Android frame when covers stack", async () => {
  const { root } = await choosingIn("grid", {
    titles: ["Harbour Lights", "Salt Roads", "Tide", "Gulls"],
    picks: [0, 3],
    stacks: true,
    perRow: 3,
  });
  const grid = gridOf(root);
  const [first, , , below] = tilesIn(root);
  const room =
    coverOf(tileOf(root, "false")).getBoundingClientRect().top -
    tileOf(root, "false").getBoundingClientRect().top;

  expect(
    Math.round(
      (below === undefined ? 0 : frameOf(below).top) -
        (first === undefined ? 0 : frameOf(first).bottom),
    ),
  ).toBe(Math.round(Number.parseFloat(grid.rowGap) + room));
});

test.each([true, false])(
  "ends every chosen Android frame in a row on one line, with one-line and two-line titles (stacks %s)",
  async (stacks) => {
    const { root } = await choosingIn("grid", {
      titles: [ONE_LINE, TWO_LINES, ONE_LINE],
      picks: [0, 1, 2],
      stacks,
    });

    expect(linesOf(tilesIn(root)[1]?.querySelector("p"))).toBe(2);
    expect(
      new Set(tilesIn(root).map((tile) => Math.round(frameOf(tile).bottom)))
        .size,
    ).toBe(1);
  },
);

test.each<[LibraryDisplay, boolean, number]>(
  (["grid", "compact"] as const).flatMap((display) =>
    [true, false].flatMap((stacks) =>
      TEXT_SCALES.map(
        (scale) =>
          [display, stacks, scale] as [LibraryDisplay, boolean, number],
      ),
    ),
  ),
)(
  "moves nothing but the cover and lifts the words with it when an Android %s tile is chosen (stacks %s, %sx text)",
  async (display, stacks, scale) => {
    zoomText(scale);
    const { root, selection, series } = await choosingIn(display, {
      titles: [ONE_LINE, TWO_LINES, "Salt Roads", "Gulls", "Tide"],
      picks: [],
      stacks,
      onCovers: WITH_COUNTS,
    });
    const before = boxesUnder(root);
    const [first] = series;
    if (first === undefined) {
      throw new Error("no series to choose");
    }

    selection.toggle(first.id);
    await chosenCount(root, 1);

    const chosen = tileOf(root, "true");
    const cover = coverOf(chosen);
    const list = root.querySelector("ul");
    const moved = [...boxesUnder(root)].filter(
      ([element, box]) =>
        list?.contains(element) === true &&
        element !== list &&
        element !== chosen &&
        !cover.contains(element) &&
        (box[2] ?? 0) > HEARD_ONLY &&
        !isWhereItBelongs(chosen.contains(element), before.get(element), box),
    );
    const was = before.get(cover) ?? [];
    const now = cover.getBoundingClientRect();

    expect(
      moved.map(
        ([element, box]) =>
          `${element.tagName} ${String(before.get(element))} -> ${String(box)}`,
      ),
    ).toEqual([]);
    expect([now.left, now.top, now.width].map(Math.round)).toEqual(
      [
        (was[0] ?? 0) + COVER_INSIDE_TILE,
        (was[1] ?? 0) + COVER_INSIDE_TILE,
        (was[2] ?? 0) - 2 * COVER_INSIDE_TILE,
      ].map(Math.round),
    );
  },
);

test("keeps a title that only just fits inside the frame on one line when its Android tile is chosen, and its row's height", async () => {
  const titles = ["Harbour Lights", ONE_LINE, "Gulls", "Tide"];
  const first = await choosingIn("grid", { titles, picks: [], stacks: true });
  const title = tileOf(first.root, "false").querySelector("p");
  const text = title?.firstChild;
  if (!(title instanceof HTMLElement) || text === null || text === undefined) {
    throw new Error("the tile drew no title");
  }
  const range = document.createRange();
  range.selectNodeContents(text);
  const spare =
    title.getBoundingClientRect().width - range.getBoundingClientRect().width;
  document.body.replaceChildren();
  clearMocks();
  await page.viewport(
    Math.round(PHONE.width + 3 * (WORDS_ROOM_IN_FRAME + HALF_A_PIXEL - spare)),
    PHONE.height,
  );
  const { root, selection, series } = await choosingIn("grid", {
    titles,
    picks: [],
    stacks: true,
  });
  const tight = tilesIn(root)[0]?.querySelector("p");
  const rowsBefore = [...root.querySelectorAll("[data-series-id]")].map(
    (cell) => Math.round(cell.getBoundingClientRect().bottom),
  );
  const tightRange = document.createRange();
  if (tight?.firstChild) {
    tightRange.selectNodeContents(tight.firstChild);
  }
  const fits =
    (tight?.getBoundingClientRect().width ?? 0) -
    tightRange.getBoundingClientRect().width;

  selection.toggle(series[0]?.id ?? ("" as SeriesId));
  await chosenCount(root, 1);

  expect(fits).toBeGreaterThanOrEqual(WORDS_ROOM_IN_FRAME);
  expect(fits).toBeLessThanOrEqual(WORDS_ROOM_IN_FRAME + 1);
  expect(linesOf(tight)).toBe(1);
  expect(
    [...root.querySelectorAll("[data-series-id]")].map((cell) =>
      Math.round(cell.getBoundingClientRect().bottom),
    ),
  ).toEqual(rowsBefore);
});

test.each<[string, Contrast | undefined]>([
  ["light", undefined],
  ["dark", undefined],
  ["light", "medium"],
  ["light", "high"],
  ["dark", "high"],
])(
  "fills a chosen Android tile with the %s theme's accent at %s contrast",
  async (theme, contrast) => {
    document.documentElement.dataset.theme = theme;
    followDisplayModes({ contrast, transparency: undefined });
    try {
      const tile = tileOf(await choosing("grid"), "true");

      expect(getComputedStyle(tile, "::before").backgroundColor).toBe(
        resolvedColour("var(--color-native-cover-accent)", "backgroundColor"),
      );
    } finally {
      followDisplayModes({ contrast: undefined, transparency: undefined });
    }
  },
);

function sheetsShownIn(tile: HTMLElement): number {
  return [...tile.querySelectorAll('[data-slot="cover-sheet"]')].filter(
    (sheet) => sheet.getClientRects().length > 0,
  ).length;
}

test("draws no stack behind a chosen Android tile, nothing outside its frame", async () => {
  const tile = tileOf(await choosing("grid"), "true");
  const frameBox = frameOf(tile);
  const outside = [...tile.querySelectorAll("*")]
    .flatMap((part) => [...part.getClientRects()])
    .filter(
      (box) =>
        box.width > HEARD_ONLY &&
        (box.top < frameBox.top - SUBPIXEL ||
          box.left < frameBox.left - SUBPIXEL ||
          box.right > frameBox.right + SUBPIXEL ||
          box.bottom > frameBox.bottom + SUBPIXEL),
    );

  expect(sheetsShownIn(tile)).toBe(0);
  expect(outside).toEqual([]);
});

test("keeps the stack behind an unchosen Android tile", async () => {
  const tile = tileOf(await choosing("grid"), "false");

  expect(sheetsShownIn(tile)).toBe(2);
});

test("dims a chosen Android cover's picture to 76% over the accent", async () => {
  const cover = coverOf(tileOf(await choosing("grid"), "true"));
  const picture = cover.querySelector("img");

  expect(picture === null ? "" : getComputedStyle(picture).opacity).toBe(
    "0.76",
  );
  expect(getComputedStyle(cover).backgroundColor).toBe(CLEAR);
});

async function chosenWithNoPicture(
  usesStandIns: boolean,
): Promise<HTMLElement> {
  mockIPC(() => ({
    series: [
      {
        id: "0190a3e4-0000-8000-8000-000000000001",
        title: ONE_LINE,
        bookCount: 1,
        unreadCount: 1,
        cover: null,
        language: null,
        hasDownloads: false,
        isConnected: true,
      },
    ],
    next: null,
  }));
  const listed = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  if (listed.status !== "ok") {
    throw new Error("the backend listed no series");
  }
  const [only] = listed.data.series;
  const selection = new Selection<SeriesId>();
  selection.begin(only?.id);
  const screen = await render(SelectingCoversHarness, {
    selection,
    series: listed.data.series,
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: DEFAULT_LIBRARY_VIEW,
    usesStandIns,
  });
  await chosenCount(screen.container, 1);
  return tileOf(screen.container, "true");
}

test("dims a chosen Android cover with no picture to 76% of its ground over the accent", async () => {
  const cover = coverOfBox(await chosenWithNoPicture(false));

  expect(getComputedStyle(cover).backgroundColor).toBe(
    resolvedColour(
      "color-mix(in oklab, var(--color-chip) 76%, transparent)",
      "backgroundColor",
    ),
  );
});

test.each(["light", "dark"])(
  "keeps the book icon of a chosen Android stand-in cover readable in the %s theme",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    const tile = await chosenWithNoPicture(true);
    const cover = coverOfBox(tile);
    const icon = cover.querySelector("[data-icon]");
    if (icon === null) {
      throw new Error("the stand-in cover drew no book icon");
    }

    expect(drawnOpacity(icon, tile)).toBe(1);
    expect(
      compositedContrast(icon, [
        getComputedStyle(tile, "::before").backgroundColor,
        getComputedStyle(cover).backgroundColor,
      ]),
    ).toBeGreaterThanOrEqual(ICON_CONTRAST);
  },
);

function badgeOf(tile: HTMLElement): HTMLElement {
  const badge = tile.querySelector<HTMLElement>('[data-slot="badge"]');
  if (badge === null) {
    throw new Error("the tile drew no count badge");
  }
  return badge;
}

/** The opacity a part is drawn at, multiplying its own and every ancestor's up to the tile. */
function drawnOpacity(part: Element, tile: HTMLElement): number {
  let opacity = 1;
  for (
    let at: Element | null = part;
    at !== null && at !== tile.parentElement;
    at = at.parentElement
  ) {
    opacity *= Number.parseFloat(getComputedStyle(at).opacity);
  }
  return opacity;
}

test.each(["light", "dark"])(
  "draws the count badge on a chosen Android cover as on any other in the %s theme",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    const root = await choosing("grid");
    const looks = (["true", "false"] as const).map((state) => {
      const tile = tileOf(root, state);
      const badge = badgeOf(tile);
      const style = getComputedStyle(badge);
      return [
        style.backgroundColor,
        style.color,
        drawnOpacity(badge, tile),
      ] as const;
    });

    expect(looks[0]).toEqual(looks[1]);
    expect(looks[0]?.[2]).toBe(1);
  },
);

test("sets a chosen Android tile's title and book count on the accent's text colour", async () => {
  const tile = tileOf(await choosing("grid", WITH_COUNTS), "true");
  const [title, books] = tile.querySelectorAll("p");

  expect([
    title && getComputedStyle(title).color,
    books && getComputedStyle(books).color,
  ]).toEqual([LIGHT_ON_ACCENT, LIGHT_ON_ACCENT]);
});

test.each(["light", "dark"])(
  "shows how far a chosen Android series is read against its panel in the %s theme",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    const tile = tileOf(
      await choosing("grid", {
        ...DEFAULT_LIBRARY_VIEW.onCovers,
        showsReadingProgress: true,
      }),
      "true",
    );
    const parts = [
      ...(tile.querySelector('[role="progressbar"]')?.children ?? []),
    ];

    expect(parts.map((part) => getComputedStyle(part).backgroundColor)).toEqual(
      [
        resolvedColour("--color-native-on-cover-accent", "backgroundColor"),
        resolvedColour(
          "color-mix(in oklab, var(--color-native-on-cover-accent) 30%, transparent)",
          "backgroundColor",
        ),
      ],
    );
  },
);

test("leaves an unchosen Android tile without a frame and its cover at full strength", async () => {
  const tile = tileOf(await choosing("grid"), "false");
  const cover = coverOf(tile);

  expect(getComputedStyle(tile, "::before").backgroundColor).toBe(CLEAR);
  expect(getComputedStyle(cover).opacity).toBe("1");
});

test("frames a chosen compact Android cover in the dark theme's accent", async () => {
  document.documentElement.dataset.theme = "dark";

  const tile = tileOf(await choosing("compact"), "true");

  expect(getComputedStyle(tile, "::before").backgroundColor).toBe(DARK_ACCENT);
});

test("tints a chosen Android list row with the accent", async () => {
  const root = await choosing("list");
  const tint = resolvedColour(
    "color-mix(in oklab, var(--color-native-cover-accent) 20%, transparent)",
    "backgroundColor",
  );

  expect([
    getComputedStyle(tileOf(root, "true")).backgroundColor,
    getComputedStyle(tileOf(root, "false")).backgroundColor,
  ]).toEqual([tint, CLEAR]);
});
