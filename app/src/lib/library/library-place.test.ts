import { expect, onTestFinished, test, vi } from "vitest";

import type { LibrarySeries } from "#lib/ipc/bindings.ts";

import { type SeriesId, seriesIdIn } from "#lib/series/series-id.ts";

import {
  type CoverGrid,
  keptTop,
  LibraryPlace,
  resizedTop,
} from "./library-place";

const VIEW = { view: { top: 100, bottom: 900 } };

test("keeps a row that stays as tall exactly where it was, even past the bottom", () => {
  expect(keptTop({ ...VIEW, top: 340, height: 200 }, 200)).toBe(340);
  expect(keptTop({ ...VIEW, top: 60, height: 200 }, 200)).toBe(60);
  expect(keptTop({ ...VIEW, top: 850, height: 200 }, 200)).toBe(850);
});

test("hides as much of a row under the bars as was hidden before it changed size", () => {
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 100)).toBe(75);
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 400)).toBe(0);
});

test("lifts a row grown past the bottom of the view back into it, never above the top", () => {
  expect(keptTop({ ...VIEW, top: 700, height: 200 }, 300)).toBe(600);
  expect(keptTop({ ...VIEW, top: 700, height: 200 }, 1000)).toBe(100);
});

test("keeps a row clear of bars grown taller since, and as far under them as before", () => {
  expect(keptTop({ ...VIEW, top: 108, height: 200 }, 200, 142)).toBe(142);
  expect(keptTop({ ...VIEW, top: 340, height: 200 }, 200, 142)).toBe(340);
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 200, 142)).toBe(92);
});

const NARROWER = { top: 60, bottom: 400 };

test("keeps the first row first at another size, as far under the bars for its height as before", () => {
  const row = { ...VIEW, top: 150, height: 200, stride: 216 };

  expect(resizedTop(row, 100, NARROWER)).toBe(85);
  expect(resizedTop({ ...row, top: 50 }, 100, NARROWER)).toBe(35);
});

test("brings no row of covers above into view whole at another size", () => {
  const row = { ...VIEW, top: 315, height: 200, stride: 216 };

  expect(resizedTop(row, 400, { top: 60, bottom: 900 })).toBe(475);
});

test("keeps the first row of all as far under what stands above it", () => {
  const row = { ...VIEW, top: 315, height: 200 };

  expect(resizedTop(row, 100, NARROWER)).toBe(275);
  expect(resizedTop(row, 100, { top: 60, bottom: 300 })).toBe(200);
});

test("leaves a row as tall under the same bars where it was", () => {
  const shorter = { top: 100, bottom: 500 };
  const row = { ...VIEW, height: 200, stride: 216 };

  expect(resizedTop({ ...row, top: 315 }, 200, shorter)).toBe(315);
  expect(resizedTop({ ...row, top: 60 }, 200, shorter)).toBe(60);
  expect(resizedTop({ ...row, top: 400, isFocused: true }, 200, shorter)).toBe(
    400,
  );
});

test("keeps a focused row where it was at another size, and all of it in view", () => {
  const row = { ...VIEW, top: 250, height: 200, isFocused: true };

  expect(resizedTop(row, 100, NARROWER)).toBe(210);
  expect(resizedTop({ ...row, top: 700 }, 100, NARROWER)).toBe(300);
  expect(resizedTop({ ...row, top: 700 }, 500, NARROWER)).toBe(60);
});

test("leaves a focused row cut off at the bottom so, unless none of it would show", () => {
  const row = { ...VIEW, top: 890, height: 200, isFocused: true };

  expect(resizedTop(row, 200, { top: 100, bottom: 899 })).toBe(890);
  expect(resizedTop(row, 250, { top: 100, bottom: 899 })).toBe(890);
  expect(resizedTop(row, 200, { top: 100, bottom: 880 })).toBe(680);
});

function sampleId(number: number): SeriesId {
  const id = seriesIdIn(
    `0190a3e4-0000-8000-8000-${String(number).padStart(12, "0")}`,
  );
  if (id === undefined) {
    throw new Error("a sample series has no id");
  }
  return id;
}

function sampleSeries(count: number, from = 1): LibrarySeries[] {
  return Array.from({ length: count }, (_, index) => ({
    id: sampleId(from + index),
    localNumber: from + index,
    title: `Sample Series ${String(from + index)}`,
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
  }));
}

const ROW_PX = 100;
const ROWS_SHOWN = 24;
const SCREEN_PX = 400;

interface FakeList {
  readonly grid: CoverGrid;
  readonly itemsRead: () => number;
}

/** A list drawn the way a grid draws one deep in it: only some of its rows, each saying its place in the whole. */
function fakeList(
  group: string,
  series: readonly LibrarySeries[],
  from: number,
): FakeList {
  const host = document.createElement("div");
  for (const [offset, { id }] of series
    .slice(from, from + ROWS_SHOWN)
    .entries()) {
    const row = document.createElement("li");
    row.setAttribute("aria-posinset", String(from + offset + 1));
    row.style.height = `${String(ROW_PX)}px`;
    const cell = document.createElement("div");
    cell.dataset.seriesId = id;
    row.append(cell);
    host.append(row);
  }
  let itemsRead = 0;
  const drawn = new Proxy(series, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/u.test(key)) {
        itemsRead += 1;
      }
      const read: unknown = Reflect.get(target, key, receiver);
      return read;
    },
  });
  return {
    grid: {
      host,
      group,
      drawn,
      series,
      rows: { has: () => false, keep: () => Promise.resolve() },
    },
    itemsRead: () => itemsRead,
  };
}

function placeOver(lists: readonly FakeList[]): {
  readonly screen: HTMLElement;
  readonly place: LibraryPlace;
} {
  const screen = document.createElement("main");
  screen.style.cssText = `height: ${String(SCREEN_PX)}px; overflow-y: auto`;
  const track = document.createElement("div");
  track.append(...lists.map(({ grid }) => grid.host));
  screen.append(track);
  document.body.append(screen);
  const place = new LibraryPlace();
  const stop = place.follow(track);
  const leave = lists.map(({ grid }) => place.join(grid));
  onTestFinished(() => {
    for (const each of leave) {
      each();
    }
    stop?.();
    screen.remove();
  });
  return { screen, place };
}

async function untilLooked(): Promise<void> {
  for (let frame = 0; frame < 2; frame += 1) {
    await new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve));
    });
  }
}

test("looks at a long list by the rows drawn, not by all it holds", async () => {
  const list = fakeList("all", sampleSeries(10_000), 5_000);
  const { screen } = placeOver([list]);
  await untilLooked();
  const before = list.itemsRead();

  screen.scrollTo(0, ROW_PX * 3);
  await untilLooked();

  expect(list.itemsRead() - before).toBeGreaterThan(0);
  expect(list.itemsRead() - before).toBeLessThanOrEqual(ROWS_SHOWN * 2);
});

test("looks at many lists by the ones in view, not by all there are", async () => {
  const lists = Array.from({ length: 900 }, (_, index) =>
    fakeList(`group ${String(index)}`, sampleSeries(5, index * 5 + 1), 0),
  );
  const { screen } = placeOver(lists);
  await untilLooked();
  const measured = vi.spyOn(Element.prototype, "getBoundingClientRect");
  const styled = vi.spyOn(window, "getComputedStyle");
  onTestFinished(() => {
    measured.mockRestore();
    styled.mockRestore();
  });

  screen.scrollTo(0, 450 * 5 * ROW_PX);
  await untilLooked();

  expect(measured.mock.calls.length).toBeGreaterThan(0);
  expect(measured.mock.calls.length).toBeLessThan(100);
  expect(styled.mock.calls.length).toBeLessThan(20);
});

/** The rows an action measures, as it does to find the one the reader is looking at. */
function rowsMeasuredBy(action: () => void): number {
  const measure = vi.spyOn(HTMLLIElement.prototype, "getBoundingClientRect");
  action();
  const { length } = measure.mock.calls;
  measure.mockRestore();
  return length;
}

test("keeps its place through a change with the focus left on a cover kept far from the screen", async () => {
  const list = fakeList("all", sampleSeries(1000), 500);
  const { screen, place } = placeOver([list]);
  screen.scrollTo(0, ROW_PX * 3);
  await untilLooked();
  const looked = rowsMeasuredBy(() => {
    place.hold("view");
  });
  const kept = document.createElement("li");
  kept.dataset.kept = "";
  kept.style.position = "absolute";
  const cell = document.createElement("div");
  cell.dataset.seriesId = sampleId(3);
  cell.tabIndex = -1;
  kept.append(cell);
  list.grid.host.prepend(kept);
  cell.focus({ preventScroll: true });

  const lookedAgain = rowsMeasuredBy(() => {
    place.hold("view");
  });

  expect(document.activeElement).toBe(cell);
  expect({ looked: looked > 0, lookedAgain }).toEqual({
    looked: true,
    lookedAgain: 0,
  });
});
