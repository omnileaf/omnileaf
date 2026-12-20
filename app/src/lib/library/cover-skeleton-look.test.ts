import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibrarySeries,
  type Platform,
} from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import CoverSkeletons from "./CoverSkeletons.svelte";
import SeriesCovers from "./SeriesCovers.svelte";

const DESKTOP = { width: 1280, height: 800 };

async function captionLinesOn(platform: Platform): Promise<number[]> {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  followCorePlatform(platform);
  const screen = await render(CoverSkeletons);
  const [, title, meta] = screen.container.querySelectorAll(
    '[data-slot="skeleton"]',
  );
  return [title, meta].map((line) => line?.getBoundingClientRect().height ?? 0);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

test("sizes linux's loading captions as the 14px name and 12px count they stand for", async () => {
  expect(await captionLinesOn("linux")).toEqual([14, 12]);
});

test("keeps the loading captions as they were on macos", async () => {
  expect(await captionLinesOn("macos")).toEqual([12, 8]);
});

const PHONE = { width: 390, height: 844 };
const SERIES = {
  id: "0190a3e4-0000-8000-8000-0000000000a1",
  title: "Tide",
  bookCount: 1,
  volumeCount: 0,
  chapterCount: 1,
  unreadCount: 0,
  isConnected: true,
  cover: null,
} as unknown as LibrarySeries;

function captionHeight(tile: Element | null | undefined): number {
  const cover = tile?.querySelector(".aspect-cover");
  return (
    (tile?.getBoundingClientRect().bottom ?? 0) -
    (cover?.getBoundingClientRect().bottom ?? 0)
  );
}

async function captionHeights(showsCount: boolean) {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  const loading = await render(CoverSkeletons, { showsCount });
  const loadingCaption = captionHeight(
    loading.container.querySelector(".aspect-cover")?.parentElement,
  );
  await loading.unmount();
  const covers = await render(SeriesCovers, {
    series: [SERIES],
    isComplete: true,
    coverUrl: () => "",
    view: {
      ...DEFAULT_LIBRARY_VIEW,
      onCovers: {
        ...DEFAULT_LIBRARY_VIEW.onCovers,
        showsVolumeAndChapterCounts: showsCount,
      },
    },
    usesStandIns: false,
  });
  const realCaption = captionHeight(
    covers.container.querySelector("[data-series-id]"),
  );
  return { loadingCaption, realCaption };
}

test("draws the loading caption as tall as the title alone on android with the counts off", async () => {
  const { loadingCaption, realCaption } = await captionHeights(false);

  expect(realCaption).toBeGreaterThan(0);
  expect(loadingCaption).toBeCloseTo(realCaption, 0);
});

test("draws the loading caption as tall as the title and count on android with the counts on", async () => {
  const { loadingCaption, realCaption } = await captionHeights(true);

  expect(realCaption).toBeGreaterThan(0);
  expect(loadingCaption).toBeCloseTo(realCaption, 0);
});

test("draws an Android phone's loading covers 8px apart with 4px corners and an 85% title line", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);

  const screen = await render(CoverSkeletons, { showsCount: false });
  const [first, second] = screen.container.querySelectorAll(".aspect-cover");
  const [, title] = screen.container.querySelectorAll('[data-slot="skeleton"]');
  const firstBox = first?.getBoundingClientRect();

  expect({
    gap: Math.round(
      (second?.getBoundingClientRect().left ?? 0) - (firstBox?.right ?? 0),
    ),
    corner: getComputedStyle(first ?? document.body).borderTopLeftRadius,
    title: Math.round(
      ((title?.getBoundingClientRect().width ?? 0) / (firstBox?.width ?? 1)) *
        100,
    ),
  }).toEqual({ gap: 8, corner: "4px", title: 85 });
});

interface DrawnBar {
  readonly below: number;
  readonly height: number;
  readonly share: number;
  readonly corner: number;
}

async function barsOn(
  size: { readonly width: number; readonly height: number },
  showsCount: boolean,
): Promise<{ tile: number; bars: DrawnBar[] }> {
  followCorePlatform("android");
  await page.viewport(size.width, size.height);
  const screen = await render(CoverSkeletons, { showsCount });
  const [cover, ...lines] = screen.container.querySelectorAll(
    '[data-slot="skeleton"]',
  );
  const coverBox = cover?.getBoundingClientRect() ?? new DOMRect();
  const tile = cover?.parentElement?.getBoundingClientRect().height ?? 0;
  const bars = lines.slice(0, showsCount ? 2 : 1).map((line) => {
    const box = line.getBoundingClientRect();
    return {
      below: Math.round(box.top - coverBox.bottom),
      height: box.height,
      share: Math.round((box.width / coverBox.width) * 100),
      corner: Math.min(
        Number.parseFloat(getComputedStyle(line).borderTopLeftRadius),
        box.height / 2,
      ),
    };
  });
  return { tile, bars };
}

test("draws an Android phone's loading name bar 12 tall, 8px under the cover, with the counts off", async () => {
  const { bars } = await barsOn(PHONE, false);

  expect(bars).toEqual([{ below: 8, height: 12, share: 85, corner: 6 }]);
});

test("draws an Android phone's loading name and count bars 12 and 10 tall, 6px apart, with the counts on", async () => {
  const { bars } = await barsOn(PHONE, true);

  expect(bars).toEqual([
    { below: 8, height: 12, share: 85, corner: 6 },
    { below: 26, height: 10, share: 50, corner: 5 },
  ]);
});

const TABLET = { width: 820, height: 1180 };

test("keeps an Android tablet's loading captions as they were", async () => {
  const [off, on] = [await barsOn(TABLET, false), await barsOn(TABLET, true)];

  expect({ off, on }).toEqual({
    off: { tile: 250, bars: [{ below: 12, height: 12, share: 80, corner: 6 }] },
    on: {
      tile: 264,
      bars: [
        { below: 12, height: 12, share: 80, corner: 6 },
        { below: 30, height: 8, share: 45, corner: 4 },
      ],
    },
  });
});
