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

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { CoverPath } from "./cover-url";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import SelectingCoversHarness from "./SelectingCoversHarness.svelte";

const PHONE = { width: 390, height: 844 };
const LIGHT_ACCENT = "rgb(50, 106, 77)";
const LIGHT_ON_ACCENT = "rgb(230, 255, 237)";
const DARK_ACCENT = "rgb(120, 217, 159)";
const CLEAR = "rgba(0, 0, 0, 0)";
const FRAME_INSET_PX = 4;
const FRAME_CORNER = "8px";
const SUBPIXEL = 0.5;

const SHORT_TITLES = ["Harbour Lights", "Salt Roads"] as const;
const ONE_LINE = "Saga";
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

function frameOf(tile: HTMLElement): DOMRect {
  const frame = getComputedStyle(tile, "::before");
  const box = tile.getBoundingClientRect();
  return new DOMRect(
    box.left + Number.parseFloat(frame.left),
    box.top + Number.parseFloat(frame.top),
    Number.parseFloat(frame.width),
    Number.parseFloat(frame.height),
  );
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

test("fills a chosen Android tile's own box with the accent and draws its cover 4px inside it", async () => {
  const tile = tileOf(await choosing("grid"), "true");
  const frame = frameOf(tile);
  const cover = coverOf(tile).getBoundingClientRect();
  const tileBox = tile.getBoundingClientRect();

  expect(getComputedStyle(tile, "::before").backgroundColor).toBe(LIGHT_ACCENT);
  expect(getComputedStyle(tile, "::before").borderTopLeftRadius).toBe(
    FRAME_CORNER,
  );
  expect(
    [frame.left, frame.top, frame.right, frame.bottom].map(Math.round),
  ).toEqual(
    [tileBox.left, tileBox.top, tileBox.right, tileBox.bottom].map(Math.round),
  );
  expect(
    [
      cover.left - frame.left,
      frame.right - cover.right,
      cover.top - frame.top,
    ].map(Math.round),
  ).toEqual([FRAME_INSET_PX, FRAME_INSET_PX, FRAME_INSET_PX]);
});

test("keeps a chosen Android cover's 2:3 shape", async () => {
  const cover = coverOf(tileOf(await choosing("grid"), "true"));
  const { width, height } = cover.getBoundingClientRect();

  expect(height / width).toBeCloseTo(3 / 2, 1);
});

test("leaves the grid's own column gap between two chosen Android neighbours, and its row gap between two chosen in one column", async () => {
  const { root } = await choosingIn("grid", {
    titles: ["Harbour Lights", "Salt Roads", "Tide", "Gulls"],
    picks: [0, 1, 3],
  });
  const grid = gridOf(root);
  const [first, second, , below] = tilesIn(root).map(frameOf);

  expect(Math.round((second?.left ?? 0) - (first?.right ?? 0))).toBe(
    Number.parseFloat(grid.columnGap),
  );
  expect(Math.round((below?.top ?? 0) - (first?.bottom ?? 0))).toBe(
    Number.parseFloat(grid.rowGap),
  );
});

test("ends every chosen Android frame in a row on one line, with one-line and two-line titles", async () => {
  const { root } = await choosingIn("grid", {
    titles: [ONE_LINE, TWO_LINES, ONE_LINE],
    picks: [0, 1, 2],
  });
  const title = tilesIn(root)[1]?.querySelector("p");
  const lines =
    title === null || title === undefined
      ? 0
      : Math.round(
          title.getBoundingClientRect().height /
            Number.parseFloat(getComputedStyle(title).lineHeight),
        );

  expect(lines).toBe(2);
  expect(
    new Set(tilesIn(root).map((tile) => Math.round(frameOf(tile).bottom))).size,
  ).toBe(1);
});

test("sets a chosen Android tile's title, progress and count 4px inside its frame", async () => {
  const { root } = await choosingIn("grid", {
    titles: [ONE_LINE, TWO_LINES],
    picks: [0, 1],
    onCovers: WITH_COUNTS,
  });

  for (const tile of tilesIn(root)) {
    const frame = frameOf(tile);
    const parts = [
      ...tile.querySelectorAll("p"),
      ...tile.querySelectorAll('[role="progressbar"]'),
    ].map((part) => {
      const box = part.getBoundingClientRect();
      const style = getComputedStyle(part);
      return {
        left: box.left + Number.parseFloat(style.paddingLeft),
        right: box.right - Number.parseFloat(style.paddingRight),
        bottom: box.bottom - Number.parseFloat(style.paddingBottom),
      };
    });
    const last = Math.max(...parts.map((part) => part.bottom));

    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      expect(Math.round(part.left - frame.left)).toBe(FRAME_INSET_PX);
      expect(Math.round(frame.right - part.right)).toBe(FRAME_INSET_PX);
    }
    expect(Math.round(frame.bottom - last)).toBeGreaterThanOrEqual(
      FRAME_INSET_PX,
    );
  }
});

test.each<LibraryDisplay>(["grid", "compact", "covers"])(
  "moves no Android %s tile when a series is chosen",
  async (display) => {
    const { root, selection, series } = await choosingIn(display, {
      titles: [ONE_LINE, TWO_LINES, "Salt Roads", "Gulls"],
      picks: [],
    });
    const boxes = () =>
      [...root.querySelectorAll("[data-series-id]")].map((cell) => {
        const box = cell.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height].map(Math.round);
      });
    const before = boxes();

    for (const one of series.slice(0, 3)) {
      selection.toggle(one.id);
    }
    await vi.waitFor(() => {
      if (root.querySelectorAll('[aria-checked="true"]').length !== 3) {
        throw new Error("the series are not chosen yet");
      }
    });

    expect(boxes()).toEqual(before);
  },
);

test.each<[LibraryDisplay, boolean, number]>([
  ["grid", false, 3],
  ["grid", true, 2],
  ["grid", true, 4],
  ["compact", true, 3],
  ["compact", false, 3],
  ["covers", true, 3],
])(
  "frames a chosen Android %s tile flush (stacks %s, %i a row), its cover 4px inside and unmoved neighbours",
  async (display, stacks, perRow) => {
    const { root } = await choosingIn(display, {
      titles: [ONE_LINE, TWO_LINES, "Salt Roads", "Gulls"],
      picks: [0, 1],
      stacks,
      perRow,
    });
    const [chosen] = tilesIn(root);
    if (chosen === undefined) {
      throw new Error("no tile is chosen");
    }
    const frame = frameOf(chosen);
    const cell = chosen.closest("[data-series-id]")?.getBoundingClientRect();
    const cover = coverOf(chosen).getBoundingClientRect();
    const grid = gridOf(root);
    const [first, second] = tilesIn(root).map(frameOf);

    expect(
      [
        cover.left - frame.left,
        frame.right - cover.right,
        cover.top - frame.top,
      ].map(Math.round),
    ).toEqual([FRAME_INSET_PX, FRAME_INSET_PX, FRAME_INSET_PX]);
    expect([frame.left, frame.top, frame.right].map(Math.round)).toEqual(
      [cell?.left ?? 0, cell?.top ?? 0, cell?.right ?? 0].map(Math.round),
    );
    expect(Math.round((second?.left ?? 0) - (first?.right ?? 0))).toBe(
      Number.parseFloat(grid.columnGap),
    );
  },
);

test.each<LibraryDisplay>(["compact", "covers"])(
  "frames a chosen Android %s tile flush, its cover 4px inside",
  async (display) => {
    const tile = tileOf(await choosing(display), "true");
    const frame = frameOf(tile);
    const cover = coverOf(tile).getBoundingClientRect();

    expect(
      [
        cover.left - frame.left,
        frame.right - cover.right,
        cover.top - frame.top,
      ].map(Math.round),
    ).toEqual([FRAME_INSET_PX, FRAME_INSET_PX, FRAME_INSET_PX]);
  },
);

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
  const frame = getComputedStyle(tile, "::before");
  const tileBox = tile.getBoundingClientRect();
  const frameBox = new DOMRect(
    tileBox.left + Number.parseFloat(frame.left),
    tileBox.top + Number.parseFloat(frame.top),
    Number.parseFloat(frame.width),
    Number.parseFloat(frame.height),
  );
  const outside = [...tile.querySelectorAll("*")]
    .flatMap((part) => [...part.getClientRects()])
    .filter(
      (box) =>
        box.top < frameBox.top - SUBPIXEL ||
        box.left < frameBox.left - SUBPIXEL ||
        box.right > frameBox.right + SUBPIXEL ||
        box.bottom > frameBox.bottom + SUBPIXEL,
    );

  expect(sheetsShownIn(tile)).toBe(0);
  expect(outside).toEqual([]);
});

test("keeps the stack behind an unchosen Android tile", async () => {
  const tile = tileOf(await choosing("grid"), "false");

  expect(sheetsShownIn(tile)).toBe(2);
});

test("dims a chosen Android cover to 76% over the accent", async () => {
  const cover = coverOf(tileOf(await choosing("grid"), "true"));

  expect(getComputedStyle(cover).opacity).toBe("0.76");
});

test("sets a chosen Android tile's title and book count on the accent's text colour", async () => {
  const tile = tileOf(await choosing("grid", WITH_COUNTS), "true");
  const [title, books] = tile.querySelectorAll("p");

  expect([
    title && getComputedStyle(title).color,
    books && getComputedStyle(books).color,
  ]).toEqual([LIGHT_ON_ACCENT, LIGHT_ON_ACCENT]);
});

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
