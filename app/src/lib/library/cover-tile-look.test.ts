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
  type Platform,
} from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import CoverBadges from "./CoverBadges.svelte";
import type { CoverPath } from "./cover-url";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import SelectingCoversHarness from "./SelectingCoversHarness.svelte";
import SeriesCovers from "./SeriesCovers.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };
const ON_COVERS: OnCovers = {
  ...DEFAULT_LIBRARY_VIEW.onCovers,
  showsUnreadCount: true,
  showsDownloaded: true,
  showsLanguage: true,
};

interface BadgeLook {
  readonly cover: { readonly corner: string };
  readonly badge: {
    readonly height: number;
    readonly corner: string;
    readonly fill: string;
    readonly label: string;
    readonly weight: string;
    readonly numerals: string;
  };
  readonly downloaded: { readonly size: number; readonly fill: string };
}

interface TileLook extends BadgeLook {
  readonly mark: {
    readonly size: number;
    readonly corner: string;
    readonly fill: string;
    readonly tick: string;
  };
  readonly emptyMark: {
    readonly edge: string;
    readonly ring: string;
    readonly fill: string;
  };
}

async function oneSeries(): Promise<LibrarySeries> {
  mockIPC(() => ({
    series: [
      {
        id: "0190a3e4-0000-8000-8000-0000000000a1",
        title: "Harbour Lights",
        bookCount: 4,
        unreadCount: 3,
        cover: "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/1",
        language: "ja",
        hasDownloads: true,
        isConnected: true,
      },
    ],
    next: null,
  }));
  const listed = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  const [series] = listed.status === "ok" ? listed.data.series : [];
  if (series === undefined) {
    throw new Error("the backend listed no series");
  }
  return series;
}

function styleOf(element: Element | null | undefined): CSSStyleDeclaration {
  if (!(element instanceof Element)) {
    throw new Error("the tile drew no element");
  }
  return getComputedStyle(element);
}

const SHADOW_LAYERS = /,(?![^(]*\))/;
const CLEAR_SHADOW = "rgba(0, 0, 0, 0) ";

function visibleShadows(boxShadow: string): string {
  const shown = boxShadow
    .split(SHADOW_LAYERS)
    .map((layer) => layer.trim())
    .filter((layer) => !layer.startsWith(CLEAR_SHADOW));
  return shown.length > 0 ? shown.join(", ") : "none";
}

function coversOf(series: LibrarySeries, display: LibraryDisplay) {
  return {
    series: [series],
    isComplete: true,
    coverUrl: (path: CoverPath) => `omni://localhost/${path}`,
    view: { ...DEFAULT_LIBRARY_VIEW, display },
    usesStandIns: false,
  };
}

async function coverOf(series: LibrarySeries): Promise<Element> {
  const screen = await render(SeriesCovers, coversOf(series, "grid"));
  return (
    screen.container.querySelector("[data-series-id] img")?.parentElement ??
    document.body
  );
}

async function markOf(
  series: LibrarySeries,
  shown: { readonly isOn: boolean; readonly display: LibraryDisplay },
): Promise<Element> {
  const selection = new Selection<SeriesId>();
  selection.begin(shown.isOn ? series.id : undefined);
  const screen = await render(SelectingCoversHarness, {
    selection,
    ...coversOf(series, shown.display),
  });
  return vi.waitFor(() => {
    const mark = screen.container.querySelector('[data-slot="selection-mark"]');
    if (mark === null) {
      throw new Error("the cell drew no selection mark");
    }
    return mark;
  });
}

function downloadMarkOf(root: ParentNode): Element {
  const mark = [
    ...root.querySelectorAll('[aria-label="Downloaded chapters"]'),
  ].at(-1);
  if (mark === undefined) {
    throw new Error("the tile drew no download mark");
  }
  return mark;
}

async function badgeLookOn(
  platform: Platform,
  theme: string,
): Promise<BadgeLook> {
  document.body.replaceChildren();
  document.documentElement.dataset.theme = theme;
  followCorePlatform(platform);
  const series = await oneSeries();
  const cover = await coverOf(series);
  await render(CoverBadges, { series, onCovers: ON_COVERS });
  const unread = page.getByRole("img", { name: "3 unread" }).last().element();
  const downloaded = downloadMarkOf(document.body);

  return {
    cover: { corner: styleOf(cover).borderTopLeftRadius },
    badge: {
      height: unread.getBoundingClientRect().height,
      corner: styleOf(unread).borderTopLeftRadius,
      fill: styleOf(unread).backgroundColor,
      label: styleOf(unread).color,
      weight: styleOf(unread).fontWeight,
      numerals: styleOf(unread).fontVariantNumeric,
    },
    downloaded: {
      size: downloaded.getBoundingClientRect().height,
      fill: styleOf(downloaded).backgroundColor,
    },
  };
}

async function lookOn(platform: Platform, theme: string): Promise<TileLook> {
  const badges = await badgeLookOn(platform, theme);
  const series = await oneSeries();
  const mark = styleOf(await markOf(series, { isOn: true, display: "grid" }));
  const emptyMark = styleOf(
    await markOf(series, { isOn: false, display: "grid" }),
  );

  return {
    ...badges,
    mark: {
      size: Number.parseFloat(mark.height),
      corner: mark.borderTopLeftRadius,
      fill: mark.backgroundColor,
      tick: mark.color,
    },
    emptyMark: {
      edge:
        emptyMark.borderTopWidth === "0px"
          ? "none"
          : `${emptyMark.borderTopWidth} ${emptyMark.borderTopColor}`,
      ring: visibleShadows(emptyMark.boxShadow),
      fill: emptyMark.backgroundColor,
    },
  };
}

function gapsAround(mark: Element): {
  top: number;
  bottom: number;
  end: number;
} {
  const cover = mark.parentElement?.getBoundingClientRect();
  if (cover === undefined) {
    throw new Error("the mark has no cover");
  }
  const box = mark.getBoundingClientRect();
  return {
    top: box.top - cover.top,
    bottom: cover.bottom - box.bottom,
    end: cover.right - box.right,
  };
}

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  clearMocks();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws iOS's tile with an accent count badge, a glass download mark and edit-mode select circles", async () => {
  const { emptyMark, ...look } = await lookOn("ios", "light");
  const { corner, ...badge } = look.badge;

  expect(Number.parseFloat(corner)).toBeGreaterThanOrEqual(badge.height / 2);
  expect({ ...look, badge }).toEqual({
    cover: { corner: "6px" },
    badge: {
      height: 20,
      fill: "rgb(47, 111, 79)",
      label: "rgb(255, 255, 255)",
      weight: "590",
      numerals: "tabular-nums",
    },
    downloaded: { size: 20, fill: "rgba(255, 255, 255, 0.78)" },
    mark: {
      size: 22,
      corner: "999px",
      fill: "rgb(47, 111, 79)",
      tick: "rgb(255, 255, 255)",
    },
  });
  expect(emptyMark.edge).toBe("none");
  expect(emptyMark.ring).toContain(
    "rgb(255, 255, 255) 0px 0px 0px 1.5px inset",
  );
});

test("draws an iPhone cover's language as a capsule and its download mark as a circle", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const series = await oneSeries();
  await render(CoverBadges, { series, onCovers: ON_COVERS });
  const marks = [
    page.getByRole("img", { name: "Japanese" }).element(),
    downloadMarkOf(document.body),
  ];

  for (const mark of marks) {
    const { width, height } = mark.getBoundingClientRect();
    expect(height).toBe(20);
    expect(width).toBeGreaterThanOrEqual(height);
    expect(
      Number.parseFloat(styleOf(mark).borderTopLeftRadius),
    ).toBeGreaterThanOrEqual(height / 2);
  }
  expect(marks[1]?.getBoundingClientRect().width).toBe(20);
});

test("puts iOS's select circle at the cover's bottom end, on a scrim with a glass blur", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const mark = await markOf(await oneSeries(), {
    isOn: false,
    display: "grid",
  });
  const style = styleOf(mark);
  const gaps = gapsAround(mark);

  expect({
    bottom: gaps.bottom,
    end: gaps.end,
    fill: style.backgroundColor,
    blur: style.backdropFilter.includes("blur(30px)"),
  }).toEqual({
    bottom: 6,
    end: 6,
    fill: "rgba(0, 0, 0, 0.2)",
    blur: true,
  });
  expect(gaps.top).toBeGreaterThan(60);
});

test("keeps iOS's select circle in the top end of a compact cover, clear of its title band", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const mark = await markOf(await oneSeries(), {
    isOn: false,
    display: "compact",
  });

  expect({
    gaps: gapsAround(mark),
    fill: styleOf(mark).backgroundColor,
  }).toMatchObject({
    gaps: { top: 5, end: 5 },
    fill: "rgba(0, 0, 0, 0.2)",
  });
});

test("darkens iOS's select circle scrim in the dark theme", async () => {
  document.documentElement.dataset.theme = "dark";
  followCorePlatform("ios");
  const mark = await markOf(await oneSeries(), {
    isOn: false,
    display: "grid",
  });

  expect(styleOf(mark).backgroundColor).toBe("rgba(0, 0, 0, 0.47)");
});

test("draws no outline round a picked cover on an iPhone or an iPad", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const series = await oneSeries();
  const phone = await markOf(series, { isOn: true, display: "grid" });
  const onPhone = styleOf(phone.parentElement).outlineWidth;

  await page.viewport(TABLET.width, TABLET.height);
  document.body.replaceChildren();
  const tablet = await markOf(series, { isOn: true, display: "grid" });

  expect([onPhone, styleOf(tablet.parentElement).outlineWidth]).toEqual([
    "0px",
    "0px",
  ]);
});

test("puts an iPad's select mark in a circle at the cover's bottom end, green once picked", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await page.viewport(TABLET.width, TABLET.height);
  const series = await oneSeries();
  const empty = await markOf(series, { isOn: false, display: "grid" });
  const emptyLook = {
    ...gapsAround(empty),
    fill: styleOf(empty).backgroundColor,
  };

  document.body.replaceChildren();
  const picked = await markOf(series, { isOn: true, display: "grid" });
  const { height } = picked.getBoundingClientRect();

  expect(emptyLook).toMatchObject({
    bottom: 6,
    end: 6,
    fill: "rgba(0, 0, 0, 0.2)",
  });
  expect(
    Number.parseFloat(styleOf(picked).borderTopLeftRadius),
  ).toBeGreaterThanOrEqual(height / 2);
  expect(styleOf(picked).backgroundColor).toBe("rgb(47, 111, 79)");
});

test("lightens iOS's count badge to the dark accent with dark words in the dark theme", async () => {
  const look = await lookOn("ios", "dark");

  expect([
    look.badge.fill,
    look.badge.label,
    look.mark.fill,
    look.mark.tick,
  ]).toEqual([
    "rgb(127, 203, 157)",
    "rgb(15, 36, 24)",
    "rgb(127, 203, 157)",
    "rgb(15, 36, 24)",
  ]);
});

test("draws Android's tile with a 16px primary count pill and no download dot", async () => {
  const { badge, downloaded, ...look } = await badgeLookOn("android", "light");
  const { corner, ...pill } = badge;

  expect(Number.parseFloat(corner)).toBeGreaterThanOrEqual(pill.height / 2);
  expect(downloaded.size).toBe(0);
  expect({ ...look, badge: pill }).toEqual({
    cover: { corner: "4px" },
    badge: {
      height: 16,
      fill: "rgb(50, 106, 77)",
      label: "rgb(230, 255, 237)",
      weight: "500",
      numerals: "normal",
    },
  });
});

test("tints Android's badges for the dark theme", async () => {
  const look = await badgeLookOn("android", "dark");

  expect([look.badge.fill, look.badge.label]).toEqual([
    "rgb(120, 217, 159)",
    "rgb(31, 72, 51)",
  ]);
});

test("rounds linux's cover and keeps its marks", async () => {
  const look = await lookOn("linux", "light");

  expect([
    look.cover.corner,
    look.downloaded.size,
    look.mark.size,
    look.mark.corner,
    look.emptyMark.ring,
  ]).toEqual(["14px", 24, 22, "6px", "none"]);
});

test("draws linux's language and download as 24px marks 6px from the cover's corner", async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  const series = await oneSeries();

  const screen = await render(CoverBadges, { series, onCovers: ON_COVERS });
  const [language, downloaded] = [
    ...screen.container.querySelectorAll("[data-slot=cover-tags] > *"),
  ];
  const tags = styleOf(
    screen.container.querySelector("[data-slot=cover-tags]"),
  );

  expect([tags.top, tags.right, tags.columnGap]).toEqual(["6px", "6px", "4px"]);
  expect([
    language?.getBoundingClientRect().height,
    styleOf(language).borderTopLeftRadius,
    styleOf(language).fontSize,
    styleOf(language).backgroundColor,
  ]).toEqual([
    24,
    "3.35544e+07px",
    "12px",
    resolvedColour("--secondary", "backgroundColor"),
  ]);
  expect([
    downloaded?.getBoundingClientRect().height,
    styleOf(downloaded).backgroundColor,
    styleOf(downloaded).color,
  ]).toEqual([
    24,
    resolvedColour("--foreground", "backgroundColor"),
    resolvedColour("--background", "color"),
  ]);
});

test("draws linux's unread count as a round 24px badge on the primary", async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  const series = await oneSeries();

  await render(CoverBadges, { series, onCovers: ON_COVERS });
  const unread = page.getByRole("img", { name: "3 unread" }).element();
  const style = styleOf(unread);

  expect([
    unread.getBoundingClientRect().height,
    unread.getBoundingClientRect().width,
    style.insetInlineStart,
    style.insetBlockStart,
    style.paddingInlineStart,
    style.borderTopLeftRadius,
    style.backgroundColor,
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
  ]).toEqual([
    24,
    24,
    "6px",
    "6px",
    "6px",
    "9999px",
    resolvedColour("--primary", "backgroundColor"),
    "12px",
    "16px",
    "500",
  ]);
});

test("draws an iPad cover's language as a glass capsule and its download mark as a glass circle", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await page.viewport(TABLET.width, TABLET.height);
  await render(CoverBadges, {
    series: await oneSeries(),
    onCovers: ON_COVERS,
  });
  const marks = [
    page.getByRole("img", { name: "Japanese" }).element(),
    downloadMarkOf(document.body),
  ];

  for (const mark of marks) {
    const { width, height } = mark.getBoundingClientRect();
    const style = styleOf(mark);
    expect(height).toBe(20);
    expect(width).toBeGreaterThanOrEqual(height);
    expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(
      height / 2,
    );
    expect(style.backgroundColor).toBe("rgba(255, 255, 255, 0.78)");
    expect(style.color).toBe("rgb(0, 0, 0)");
  }
});

test("keeps an iPad's cover and count badge, with a round mark", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const { cover, badge, downloaded, mark } = await lookOn("ios", "light");

  expect([
    cover.corner,
    badge.height,
    downloaded.size,
    mark.size,
    mark.corner,
  ]).toEqual(["6px", 24, 20, 22, "999px"]);
});

test("gives a list row's downloaded mark the covers' blur on an iPad, at its own size", async () => {
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await page.viewport(TABLET.width, TABLET.height);
  const series = await oneSeries();

  const mark = styleOf(await markOf(series, { isOn: true, display: "list" }));
  const markLook = [Number.parseFloat(mark.height), mark.borderTopLeftRadius];
  document.body.replaceChildren();
  await render(SeriesCovers, coversOf(series, "list"));
  const downloaded = downloadMarkOf(document.body);

  expect([
    ...markLook,
    downloaded.getBoundingClientRect().height,
    styleOf(downloaded).backdropFilter,
  ]).toEqual([22, "6px", 22, "blur(24px)"]);
});

test("sets Android's count pill in 11px type with 4px sides and the cover title in 14px type and the book count in 12px type", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const series = await oneSeries();
  const { view, ...covers } = coversOf(series, "grid");
  await render(SeriesCovers, {
    ...covers,
    view: {
      ...view,
      onCovers: { ...view.onCovers, showsVolumeAndChapterCounts: true },
    },
  });
  const cell = document.querySelector("[data-series-id]");
  const unread = styleOf(cell?.querySelector('[role="img"]'));
  const [title, count] = [...(cell?.querySelectorAll("p") ?? [])].map(styleOf);
  const typeOf = (style: CSSStyleDeclaration | undefined) => [
    style?.fontSize,
    style?.lineHeight,
    style?.fontWeight,
    style?.letterSpacing,
  ];

  expect({
    unread: [...typeOf(unread), unread.paddingInlineStart],
    title: typeOf(title),
    count: typeOf(count),
  }).toEqual({
    unread: ["11px", "16px", "500", "0.5px", "4px"],
    title: ["14px", "20px", "400", "0.25px"],
    count: ["12px", "16px", "400", "0.4px"],
  });
});

test.each<[Platform, string, string]>([
  ["android", "16px", "8px"],
  ["ios", "20px", "12px"],
])(
  "spaces %s's covers %s between rows and %s between columns",
  async (platform, rows, columns) => {
    followCorePlatform(platform);
    await render(SeriesCovers, coversOf(await oneSeries(), "grid"));
    let track = document.querySelector("[data-series-id]")?.parentElement;
    while (track && getComputedStyle(track).display !== "grid") {
      track = track.parentElement;
    }
    const grid = getComputedStyle(track ?? document.body);

    expect([grid.rowGap, grid.columnGap]).toEqual([rows, columns]);
  },
);

async function coverBoxOn(
  platform: Platform,
  display: LibraryDisplay,
): Promise<CSSStyleDeclaration> {
  document.body.replaceChildren();
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(SeriesCovers, coversOf(await oneSeries(), display));
  const picture = await vi.waitFor(() => {
    const found = document.querySelector("[data-series-id] img");
    if (found === null) {
      throw new Error("the cell drew no cover picture");
    }
    return found;
  });
  return styleOf(picture.parentElement);
}

test.each<LibraryDisplay>(["grid", "compact", "list"])(
  "draws Android's %s cover without an edge line on a phone",
  async (display) => {
    const cover = await coverBoxOn("android", display);

    expect(cover.borderTopWidth).toBe("0px");
  },
);

test.each<[Platform, LibraryDisplay]>([
  ["ios", "grid"],
  ["ios", "list"],
  ["linux", "grid"],
])("keeps %s's %s cover edge line", async (platform, display) => {
  const cover = await coverBoxOn(platform, display);

  expect(cover.borderTopWidth).toBe("1px");
});

test("draws Android's cover without an edge line on a tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const cover = await coverBoxOn("android", "grid");

  expect(cover.borderTopWidth).toBe("0px");
});

async function renderedOn(
  platform: Platform,
  display: LibraryDisplay,
): Promise<Element> {
  document.body.replaceChildren();
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(SeriesCovers, {
    ...coversOf(await oneSeries(), display),
    view: {
      ...DEFAULT_LIBRARY_VIEW,
      display,
      onCovers: ON_COVERS,
    },
  });
  return vi.waitFor(() => {
    const cell = document.querySelector("[data-series-id]");
    if (cell === null) {
      throw new Error("the library drew no series");
    }
    return cell;
  });
}

test("draws Android's list cover 56px tall at the cover's shape", async () => {
  const cell = await renderedOn("android", "list");

  const cover = cell.querySelector('[data-slot="list-cover"]');

  const box = cover?.getBoundingClientRect();
  expect(box?.height).toBeCloseTo(56, 0);
  expect(box?.width).toBeCloseTo((56 * 2) / 3, 0);
});

test("sets Android's list unread count as a 24px tonal chip in 12px type", async () => {
  const cell = await renderedOn("android", "list");

  const unread = styleOf(cell.querySelector('[aria-label="3 unread"]'));

  expect({
    height: unread.height,
    corner: unread.borderTopLeftRadius,
    fill: unread.backgroundColor,
    label: unread.color,
    type: [unread.fontSize, unread.lineHeight, unread.fontWeight],
  }).toEqual({
    height: "24px",
    corner: "8px",
    fill: "rgb(208, 232, 215)",
    label: "rgb(65, 87, 73)",
    type: ["12px", "16px", "500"],
  });
});

test("keeps iOS's list cover and the filled unread count on Linux", async () => {
  const ios = await renderedOn("ios", "list");
  const iosCover = ios.querySelector('[data-slot="list-cover"]');
  const iosWidth = iosCover?.getBoundingClientRect().width;
  const linux = await renderedOn("linux", "list");

  const unread = styleOf(linux.querySelector('[aria-label="3 unread"]'));

  expect([iosWidth, unread.backgroundColor]).toEqual([
    48,
    resolvedColour("--primary", "backgroundColor"),
  ]);
});

test("sets Android's compact title in 12px medium type", async () => {
  const cell = await renderedOn("android", "compact");

  const title = styleOf(cell.querySelector("p"));

  expect([
    title.fontSize,
    title.lineHeight,
    title.fontWeight,
    title.letterSpacing,
  ]).toEqual(["12px", "16px", "500", "0.5px"]);
});

test("keeps Android's list row as it was on a tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const cell = await renderedOn("android", "list");

  const box = cell
    .querySelector('[data-slot="list-cover"]')
    ?.getBoundingClientRect();
  const unread = styleOf(cell.querySelector('[aria-label="3 unread"]'));

  expect([box?.width, unread.backgroundColor]).toEqual([
    54,
    resolvedColour("--primary", "backgroundColor"),
  ]);
});
