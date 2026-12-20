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
  type LibraryView,
} from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { CoverPath } from "./cover-url";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import SeriesCovers from "./SeriesCovers.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const WINDOW_FILL = "rgb(247, 250, 245)";
const ON_SURFACE = "rgb(44, 53, 46)";
const CONTROL_FILL = "rgb(219, 229, 220)";
const MUTED = "rgb(88, 97, 90)";

const STARTED = "Harbour Lights";
const TAG_SIDES = 8;
const SHAPE_SETTLES_MS = 600;
const DISC = 40;
const UNOPENED = "Salt Roads";

async function listed(): Promise<readonly LibrarySeries[]> {
  mockIPC(() => ({
    series: [
      {
        id: "0190a3e4-0000-8000-8000-0000000000a1",
        title: STARTED,
        bookCount: 4,
        unreadCount: 3,
        cover: "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/1",
        language: "ja",
        hasDownloads: true,
        isConnected: true,
        continuesFrom: "0190a3e4-0000-8000-8000-0000000000b1",
      },
      {
        id: "0190a3e4-0000-8000-8000-0000000000a2",
        title: UNOPENED,
        bookCount: 5,
        unreadCount: 5,
        cover: "thumb/v1/0190a3e4-0000-8000-8000-000000000002/1/1",
        language: "en",
        hasDownloads: false,
        isConnected: true,
      },
    ],
    next: null,
  }));
  const answer = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  if (answer.status !== "ok") {
    throw new Error("the backend listed no series");
  }
  return answer.data.series;
}

function viewOf(display: LibraryDisplay, perRow = 3): LibraryView {
  return {
    ...DEFAULT_LIBRARY_VIEW,
    display,
    fitsCoversToWidth: false,
    stacksSeriesCovers: false,
    coversPerRow: { ...DEFAULT_LIBRARY_VIEW.coversPerRow, phone: perRow },
    onCovers: {
      ...DEFAULT_LIBRARY_VIEW.onCovers,
      showsUnreadCount: true,
      showsLanguage: true,
      showsDownloaded: true,
      showsContinueButton: true,
      showsReadingProgress: true,
      showsVolumeAndChapterCounts: true,
    },
  };
}

async function drawn(
  display: LibraryDisplay,
  perRow = 3,
  stacksSeriesCovers = false,
): Promise<void> {
  await render(SeriesCovers, {
    series: await listed(),
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: { ...viewOf(display, perRow), stacksSeriesCovers },
    usesStandIns: false,
  });
  await vi.waitFor(() => {
    if (document.querySelectorAll("[data-series-id] img").length < 2) {
      throw new Error("the covers are not drawn yet");
    }
  });
}

function cellOf(title: string): HTMLElement {
  const cell = [
    ...document.querySelectorAll<HTMLElement>("[data-series-id]"),
  ].find((one) => one.textContent.includes(title));
  if (cell === undefined) {
    throw new Error(`no cell for ${title}`);
  }
  return cell;
}

function coverBoxOf(title: string): DOMRect {
  const picture = cellOf(title).querySelector("img")?.parentElement;
  if (!(picture instanceof HTMLElement)) {
    throw new Error(`no cover for ${title}`);
  }
  return picture.getBoundingClientRect();
}

function boxOf(element: Element | null | undefined): DOMRect {
  if (!(element instanceof Element)) {
    throw new Error("no element to measure");
  }
  return element.getBoundingClientRect();
}

function labelWidthOf(tag: Element | null): number {
  const range = document.createRange();
  range.selectNodeContents(tag ?? document.body);
  return range.getBoundingClientRect().width;
}

function textOf(cell: HTMLElement, text: string): HTMLElement {
  const found = [...cell.querySelectorAll<HTMLElement>("p, span")].find(
    (element) => element.textContent.trim() === text,
  );
  if (found === undefined) {
    throw new Error(`no ${text} in the cell`);
  }
  return found;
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

test("lines every Android phone grid title up 20px under its cover, past the progress row", async () => {
  await drawn("grid");

  const started = cellOf(STARTED);
  const cover = coverBoxOf(STARTED);
  const bar = boxOf(started.querySelector('[role="progressbar"]'));
  const titles = [STARTED, UNOPENED].map(
    (title) =>
      boxOf(textOf(cellOf(title), title)).top - coverBoxOf(title).bottom,
  );

  expect({
    bar: [bar.top - cover.bottom, bar.height],
    titles,
  }).toEqual({ bar: [8, 4], titles: [20, 20] });
});

test("sets the book count 4px under an Android phone grid title", async () => {
  await drawn("grid");

  const cell = cellOf(UNOPENED);
  const title = textOf(cell, UNOPENED);
  const count = boxOf(title.nextElementSibling);

  expect(count.top - boxOf(title).bottom).toBe(4);
});

test("draws the language on an Android phone cover as a 16px tag, 4px either side of its letters, on the window colour", async () => {
  await drawn("grid");

  const tag = cellOf(STARTED).querySelector('[aria-label="Japanese"]');
  const style = getComputedStyle(tag ?? document.body);
  const cover = coverBoxOf(STARTED);

  expect({
    size: [Math.round(boxOf(tag).width - labelWidthOf(tag)), boxOf(tag).height],
    corner: style.borderTopLeftRadius,
    fill: style.backgroundColor,
    label: style.color,
    type: [style.fontSize, style.lineHeight, style.fontWeight],
    inset: [cover.right - boxOf(tag).right, boxOf(tag).top - cover.top],
  }).toEqual({
    size: [TAG_SIDES, 16],
    corner: "4px",
    fill: WINDOW_FILL,
    label: ON_SURFACE,
    type: ["11px", "16px", "500"],
    inset: [4, 4],
  });
});

test.each([
  [3, 40, 24],
  [4, 32, 20],
])(
  "insets Continue 4px into the corner of an Android phone cover at %i a row, %ipx with a %ipx mark",
  async (perRow, disc, mark) => {
    await drawn("grid", perRow);

    const cover = coverBoxOf(STARTED);
    const button = cellOf(STARTED).querySelector('a[href^="/read/"]');
    const box = boxOf(button);

    expect({
      size: [box.width, box.height],
      mark: boxOf(
        button?.querySelector('[data-icon="play"]:not([data-lucide-size])'),
      ).width,
      inset: [cover.right - box.right, cover.bottom - box.bottom],
    }).toEqual({ size: [disc, disc], mark, inset: [4, 4] });
  },
);

function hold(element: Element | null): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("no element to hold");
  }
  element.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: 1,
      isPrimary: true,
      button: 0,
      buttons: 1,
      bubbles: true,
      cancelable: true,
    }),
  );
  return element;
}

test("squares a held Continue on an Android phone cover to 8px corners under the pressed tint, from round at rest", async () => {
  await drawn("grid");
  const button = cellOf(STARTED).querySelector('a[href^="/read/"]');
  const resting = getComputedStyle(button ?? document.body);
  const rest = {
    round: Number.parseFloat(resting.borderTopLeftRadius) >= DISC / 2,
    layer: resting.backgroundImage,
  };

  const held = getComputedStyle(hold(button));

  await vi.waitFor(() => {
    expect(held.borderTopLeftRadius).toBe("8px");
  });
  expect(rest).toEqual({ round: true, layer: "none" });
  expect(held.backgroundImage).toContain("linear-gradient");
});

test("keeps a held Continue round on an Android tablet cover", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await drawn("grid");
  const button = cellOf(STARTED).querySelector('a[href^="/read/"]');

  const held = getComputedStyle(hold(button));
  await new Promise((settled) => setTimeout(settled, SHAPE_SETTLES_MS));

  expect(Number.parseFloat(held.borderTopLeftRadius)).toBeGreaterThan(8);
  expect(held.backgroundImage).toBe("none");
});

test("insets Continue 4px into the corner of an Android phone's stacked cover", async () => {
  await drawn("grid", 3, true);

  const cover = coverBoxOf(STARTED);
  const box = boxOf(cellOf(STARTED).querySelector('a[href^="/read/"]'));

  expect([cover.right - box.right, cover.bottom - box.bottom]).toEqual([4, 4]);
});

test("draws an Android phone's covers-only view as the grid, Continue 4px into the corner", async () => {
  await drawn("covers");

  const cover = coverBoxOf(STARTED);
  const box = boxOf(cellOf(STARTED).querySelector('a[href^="/read/"]'));

  expect([cover.right - box.right, cover.bottom - box.bottom]).toEqual([4, 4]);
});

test("lays an Android phone tile's press layer over its cover and words, 4px past them", async () => {
  await drawn("grid");

  const link = cellOf(STARTED).querySelector("a[data-pickable-link]");
  const layer = getComputedStyle(link ?? document.body, "::after");
  const linkBox = boxOf(link);

  expect({
    corner: layer.borderTopLeftRadius,
    size: [
      Math.round(Number.parseFloat(layer.width) - linkBox.width),
      Math.round(Number.parseFloat(layer.height) - linkBox.height),
    ],
    start: [layer.insetInlineStart, layer.insetBlockStart],
  }).toEqual({ corner: "4px", size: [8, 8], start: ["-4px", "-4px"] });
});

test("keeps the progress row under an Android phone's compact cover", async () => {
  await drawn("compact");

  const cover = coverBoxOf(STARTED);
  const bar = boxOf(cellOf(STARTED).querySelector('[role="progressbar"]'));
  const unopened = boxOf(cellOf(UNOPENED)).bottom - coverBoxOf(UNOPENED).bottom;

  expect({
    bar: [bar.top - cover.bottom, bar.height],
    room: unopened,
  }).toEqual({ bar: [8, 4], room: 12 });
});

test("sets an Android phone's compact title 8px in from the cover's edges on a 24px fade", async () => {
  await drawn("compact");

  const cell = cellOf(UNOPENED);
  const title = textOf(cell, UNOPENED);
  const band = title.parentElement;
  const style = getComputedStyle(band ?? document.body);
  const cover = coverBoxOf(UNOPENED);

  expect({
    padding: [
      style.paddingBlockStart,
      style.paddingInlineStart,
      style.paddingInlineEnd,
      style.paddingBlockEnd,
    ],
    end: cover.bottom - boxOf(band).bottom,
  }).toEqual({ padding: ["24px", "8px", "8px", "8px"], end: 0 });
});

test("lifts Continue clear of an Android phone's compact title, 4px in from the edge", async () => {
  await drawn("compact");

  const cover = coverBoxOf(STARTED);
  const box = boxOf(cellOf(STARTED).querySelector('a[href^="/read/"]'));

  expect([cover.right - box.right, cover.bottom - box.bottom]).toEqual([4, 44]);
});

test("keeps an Android tablet's grid tile as it was", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await drawn("grid");

  const tag = cellOf(STARTED).querySelector('[aria-label="Japanese"]');
  const cover = coverBoxOf(STARTED);
  const title = boxOf(textOf(cellOf(UNOPENED), UNOPENED));
  const link = cellOf(STARTED).querySelector("a[data-pickable-link]");

  expect({
    tag: getComputedStyle(tag ?? document.body).borderTopLeftRadius,
    title: title.top - coverBoxOf(UNOPENED).bottom,
    layer: getComputedStyle(link ?? document.body, "::after").content,
    disc:
      cover.right -
      boxOf(cellOf(STARTED).querySelector('a[href^="/read/"]')).right,
  }).toEqual({ tag: "6px", title: 8, layer: "none", disc: 8 });
});

test("draws an Android phone list row's language tag 16px tall, 4px either side of its letters, with 4px corners", async () => {
  await drawn("list");

  const tag = cellOf(STARTED).querySelector('[aria-label="Japanese"]');
  const style = getComputedStyle(tag ?? document.body);

  expect({
    size: [Math.round(boxOf(tag).width - labelWidthOf(tag)), boxOf(tag).height],
    corner: style.borderTopLeftRadius,
    fill: style.backgroundColor,
    type: [style.fontSize, style.lineHeight, style.fontWeight],
  }).toEqual({
    size: [TAG_SIDES, 16],
    corner: "4px",
    fill: CONTROL_FILL,
    type: ["11px", "16px", "500"],
  });
});

test("runs an Android phone's list rows edge to edge, 72px tall or 88px with progress", async () => {
  await drawn("list");

  const list = boxOf(cellOf(STARTED).closest("ul"));
  const rows = [UNOPENED, STARTED].map((title) => {
    const row = cellOf(title);
    return {
      width: boxOf(row).width - list.width,
      height: boxOf(row).height,
      coverStart: coverBoxOf(title).left - boxOf(row).left,
    };
  });

  expect(rows).toEqual([
    { width: 32, height: 72, coverStart: 16 },
    { width: 32, height: 88, coverStart: 16 },
  ]);
});

test("draws no downloaded mark on an Android phone list row", async () => {
  await drawn("list");

  const marks = cellOf(STARTED).querySelectorAll(
    '[aria-label="Downloaded chapters"]',
  );

  expect(marks).toHaveLength(0);
});

test("ends an Android phone list row with Continue as a muted 40px icon button at its top", async () => {
  await drawn("list");

  const row = boxOf(cellOf(STARTED));
  const button = cellOf(STARTED).querySelector('a[href^="/read/"]');
  const box = boxOf(button);
  const style = getComputedStyle(button ?? document.body);

  expect({
    size: [box.width, box.height],
    mark: boxOf(
      button?.querySelector('[data-icon="play"]:not([data-lucide-size])'),
    ).width,
    place: [row.right - box.right, box.top - row.top],
    colour: style.color,
    fill: style.backgroundColor,
  }).toEqual({
    size: [40, 40],
    mark: 24,
    place: [12, 0],
    colour: MUTED,
    fill: "rgba(0, 0, 0, 0)",
  });
});

test("names a cover tile by its title, then its language, books, unread and how much is read", async () => {
  await drawn("grid");

  await expect
    .element(
      page.getByRole("link", {
        name: `${STARTED}, Japanese, 4 books, 3 unread, 25% read`,
        exact: true,
      }),
    )
    .toBeVisible();
  await expect
    .element(
      page.getByRole("link", {
        name: `${UNOPENED}, English, 5 books, 5 unread`,
        exact: true,
      }),
    )
    .toBeVisible();
});

test("leaves the language out of a cover tile's name when covers do not show it", async () => {
  await render(SeriesCovers, {
    series: await listed(),
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: {
      ...viewOf("grid"),
      onCovers: { ...viewOf("grid").onCovers, showsLanguage: false },
    },
    usesStandIns: false,
  });

  await expect
    .element(
      page.getByRole("link", {
        name: `${UNOPENED}, 5 books, 5 unread`,
        exact: true,
      }),
    )
    .toBeVisible();
});

test("leaves a named cover tile's unread badge and progress bar out of what is read inside it", async () => {
  await drawn("grid");

  const link = cellOf(STARTED).querySelector("a");

  expect(
    link?.querySelector("[role='img']")?.closest("[aria-hidden='true']"),
  ).not.toBeNull();
  expect(
    link
      ?.querySelector("[role='progressbar']")
      ?.closest("[aria-hidden='true']"),
  ).not.toBeNull();
});
