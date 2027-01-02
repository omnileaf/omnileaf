import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { DEFAULT_LIBRARY_VIEW, type LibrarySeries } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { seriesIdIn } from "#lib/series/series-id.ts";

import { LibraryPlace } from "./library-place";
import PlacedCoversHarness from "./PlacedCoversHarness.svelte";

const SERIES = 400;
const FOCUSED = 5;
const FRAMES_TO_SETTLE = 6;

function sampleSeries(number: number): LibrarySeries {
  const id = seriesIdIn(
    `0190a3e4-0000-8000-8000-${String(number).padStart(12, "0")}`,
  );
  if (id === undefined) {
    throw new Error("a sample series has no id");
  }
  return {
    id,
    localNumber: number,
    title: `Sample Series ${String(number)}`,
    bookCount: 1,
    volumeCount: 0,
    chapterCount: 0,
    unreadCount: 1,
    cover: null,
    language: null,
    hasDownloads: false,
    isConnected: true,
    isAdult: false,
    continuesFrom: null,
  };
}

async function settled(): Promise<void> {
  for (let frame = 0; frame < FRAMES_TO_SETTLE; frame += 1) {
    await new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve));
    });
  }
}

test("moves the focus from a cover far from the screen to one on it once the reader has the list drawn anew", async () => {
  followCorePlatform("linux");
  await page.viewport(1280, 800);
  const series = Array.from({ length: SERIES }, (_, index) =>
    sampleSeries(index + 1),
  );
  const place = new LibraryPlace();
  const screen = await render(PlacedCoversHarness, {
    place,
    series,
    isComplete: true,
    coverUrl: (path: string) => path,
    view: DEFAULT_LIBRARY_VIEW,
    usesStandIns: false,
  });
  await settled();
  const main = screen.getByRole("main").element();
  const cover = main.querySelectorAll<HTMLElement>("[data-pickable-link]")[
    FOCUSED
  ];
  cover?.focus({ preventScroll: true });
  main.scrollTo({ top: main.scrollHeight / 2 });
  await settled();
  const focusedBefore = document.activeElement;

  place.hold("filter");
  await screen.rerender({ series: series.toSpliced(SERIES / 4, 1) });
  await settled();

  expect(focusedBefore).toBe(cover);
  const focused = document.activeElement;
  expect(focused?.matches("[data-pickable-link]")).toBe(true);
  expect(focused?.closest("[data-kept]")).toBeNull();
  const { top = -1, bottom = Infinity } =
    focused?.getBoundingClientRect() ?? {};
  expect(bottom).toBeGreaterThan(0);
  expect(top).toBeLessThan(window.innerHeight);
});
