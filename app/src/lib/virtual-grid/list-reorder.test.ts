import { createRawSnippet } from "svelte";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import VirtualGrid from "./VirtualGrid.svelte";
import VirtualTable from "./VirtualTable.svelte";

interface Sample {
  readonly id: string;
  readonly height: number;
  readonly isHeading?: boolean;
}

interface Asked {
  readonly items: readonly Sample[];
  readonly orderedBy: string;
}

const COUNT = 60;
const LONG_COUNT = 400;
const ROW_HEIGHT = 80;
const LABEL = "Samples";
const FRAMES_TO_SETTLE = 4;
const SLACK_PX = 1;
const BAR_HEIGHT = 100;
const MIDDLE = 30;

const cell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<div style="block-size: ${String(sample().height)}px"><button type="button" data-sample="${sample().id}">Sample ${sample().id}</button></div>`,
}));

const head = createRawSnippet(() => ({
  render: () => `<thead><tr aria-rowindex="1"><th>Name</th></tr></thead>`,
}));

const row = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<tr style="block-size: ${String(ROW_HEIGHT)}px"><td><button type="button" data-sample="${sample().id}">Sample ${sample().id}</button></td></tr>`,
}));

function samples(
  count = COUNT,
  heightOf: (index: number) => number = () => ROW_HEIGHT,
) {
  return Array.from({ length: count }, (_, index): Sample => {
    return { id: String(index), height: heightOf(index) };
  });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

async function settled(): Promise<void> {
  for (let frame = 0; frame < FRAMES_TO_SETTLE; frame += 1) {
    await nextFrame();
  }
}

function motionsIn(within: Element): Animation[] {
  return within.getAnimations({ subtree: true });
}

function endMotions(): void {
  for (const motion of motionsIn(document.body)) {
    motion.finish();
  }
}

function framesOf(id: number): ComputedKeyframe[] {
  const row = rowOf(id);
  return (row === undefined ? [] : motionsIn(row)).flatMap(({ effect }) =>
    effect instanceof KeyframeEffect ? effect.getKeyframes() : [],
  );
}

function movedFrom(id: number): unknown {
  return framesOf(id).find((frame) => "translate" in frame)?.["translate"];
}

function rowOf(id: number): HTMLElement | undefined {
  const button = document.querySelector(`[data-sample="${String(id)}"]`);
  return button?.closest<HTMLElement>("li, tr") ?? undefined;
}

function topOf(id: number): number {
  const top = rowOf(id)?.getBoundingClientRect().top;
  if (top === undefined) {
    throw new Error(`row ${String(id)} is not drawn`);
  }
  return top;
}

async function scrollTo(id: number, below = 0): Promise<void> {
  window.scrollTo(0, 400 + id * ROW_HEIGHT);
  await settled();
  window.scrollBy(0, topOf(id) - below);
  await settled();
}

const spacers: HTMLElement[] = [];

function spacer(height: number, style = ""): HTMLElement {
  const space = document.createElement("div");
  space.style.cssText = `block-size: ${String(height)}px; ${style}`;
  spacers.push(space);
  return space;
}

afterEach(() => {
  for (const space of spacers.splice(0)) {
    space.remove();
  }
  window.scrollTo(0, 0);
});

type Draw = (
  asked: Asked & { isComplete?: boolean; onNearEnd?: () => void },
) => Promise<(asked: Asked) => Promise<void>>;

const drawGrid: Draw = async (asked) => {
  document.body.prepend(spacer(400));
  const screen = await render(VirtualGrid<Sample>, {
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    cell,
    class: "grid-cols-1",
    isHeading: (sample: Sample) => sample.isHeading === true,
    ...asked,
  });
  document.body.append(spacer(1200));
  await settled();
  return (next) => screen.rerender({ ...next });
};

const drawTable: Draw = async (asked) => {
  document.body.prepend(spacer(400));
  const screen = await render(VirtualTable<Sample>, {
    key: (sample: Sample) => sample.id,
    label: LABEL,
    columns: 1,
    isComplete: true,
    head,
    row,
    ...asked,
  });
  document.body.append(spacer(1200));
  await settled();
  return (next) => screen.rerender({ ...next });
};

const UP = "ascending";
const DOWN = "descending";

for (const [name, draw] of [
  ["a grid", drawGrid],
  ["a table", drawTable],
] as const) {
  describe(`${name} put in another order`, () => {
    test("keeps the first whole row in view in its place", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      endMotions();
      expect(topOf(MIDDLE)).toBeCloseTo(30, 0);
      expect(topOf(MIDDLE + 1)).toBeLessThan(topOf(MIDDLE));
    });

    test("comes back to the very same place when put back in the first order", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);
      const place = window.scrollY;

      await reorder({ items: items.toReversed(), orderedBy: DOWN });
      await reorder({ items, orderedBy: UP });

      await settled();
      expect(Math.abs(window.scrollY - place)).toBeLessThanOrEqual(SLACK_PX);
    });

    test("holds the next row in view when the first one is no longer listed", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);
      const place = topOf(MIDDLE + 1);

      await reorder({
        items: items.filter(({ id }) => id !== String(MIDDLE)).toReversed(),
        orderedBy: DOWN,
      });

      await settled();
      endMotions();
      expect(topOf(MIDDLE + 1)).toBeCloseTo(place, 0);
    });

    test("leaves the page where it is when no row in view is still listed", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(10, 30);
      const place = window.scrollY;

      await reorder({
        items: items.slice(MIDDLE).toReversed(),
        orderedBy: DOWN,
      });

      await settled();
      expect(window.scrollY).toBeCloseTo(place, 0);
    });

    test("leaves the page where it is when the list is seen from its start", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      window.scrollTo(0, 200);
      await settled();

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      expect(window.scrollY).toBe(200);
      expect(rowOf(COUNT - 1)).toBeDefined();
    });

    test("keeps the focused row in its place, and the focus on it, from the start of the list too", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      window.scrollTo(0, 300);
      await settled();
      const button = rowOf(2)?.querySelector("button");
      button?.focus({ preventScroll: true });
      const place = topOf(2);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      endMotions();
      expect(topOf(2)).toBeCloseTo(place, 0);
      expect(document.activeElement?.getAttribute("data-sample")).toBe("2");
    });

    test("takes a row under a pinned bar as out of view", async () => {
      document.body.prepend(
        spacer(BAR_HEIGHT, "position: sticky; inset-block-start: 0"),
      );
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);
      const place = topOf(MIDDLE + 1);
      expect(place).toBeGreaterThanOrEqual(BAR_HEIGHT);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      endMotions();
      expect(topOf(MIDDLE + 1)).toBeCloseTo(place, 0);
    });

    test("takes no row as covered by a panel pinned beside the list", async () => {
      document.body.style.paddingInlineEnd = "200px";
      onTestFinished(() => {
        document.body.style.paddingInlineEnd = "";
      });
      document.body.prepend(
        spacer(
          600,
          "position: fixed; inset-block-start: 0; inset-inline-end: 0; inline-size: 200px",
        ),
      );
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      endMotions();
      expect(topOf(MIDDLE)).toBeCloseTo(30, 0);
    });

    test("asks for no more rows to find the one it holds", async () => {
      const onNearEnd = vi.fn();
      const items = samples(LONG_COUNT);
      const reorder = await draw({
        items,
        orderedBy: UP,
        isComplete: false,
        onNearEnd,
      });
      await scrollTo(LONG_COUNT / 2, 30);
      onNearEnd.mockClear();

      await reorder({ items: items.toReversed(), orderedBy: DOWN });

      await settled();
      expect(onNearEnd).not.toHaveBeenCalled();
    });

    test("moves the rows around the one it holds from where they stood", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });
      await expect
        .poll(() => motionsIn(document.body).length)
        .toBeGreaterThan(0);

      expect(movedFrom(MIDDLE)).toBeUndefined();
      expect(movedFrom(MIDDLE + 1)).toBe(`0px ${String(2 * ROW_HEIGHT)}px`);
    });

    test("fades the rows further off into their places without moving them", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);

      await reorder({ items: items.toReversed(), orderedBy: DOWN });
      await expect
        .poll(() => motionsIn(document.body).length)
        .toBeGreaterThan(0);

      expect(movedFrom(MIDDLE + 2)).toBeUndefined();
      expect(
        framesOf(MIDDLE + 2).map((frame) => Number(frame["opacity"])),
      ).toEqual([0, 1]);
    });

    test("goes on from where the rows are when put back while they move", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);
      await reorder({ items: items.toReversed(), orderedBy: DOWN });
      await expect
        .poll(() => motionsIn(document.body).length)
        .toBeGreaterThan(0);
      for (const motion of motionsIn(document.body)) {
        motion.pause();
        motion.currentTime = 0;
      }

      await reorder({ items, orderedBy: UP });
      await settled();

      const beside = rowOf(MIDDLE + 1);
      expect(beside === undefined ? [] : motionsIn(beside)).toEqual([]);
      expect(topOf(MIDDLE + 1)).toBeCloseTo(30 + ROW_HEIGHT, 0);
    });

    test("moves no rows when they change without a new order", async () => {
      const items = samples();
      const reorder = await draw({ items, orderedBy: UP });
      await scrollTo(MIDDLE, 30);

      await reorder({ items: items.slice(5), orderedBy: UP });

      await nextFrame();
      expect(motionsIn(document.body)).toEqual([]);
    });
  });
}

test("keeps a row in its place among rows of many heights", async () => {
  const items = samples(COUNT, (index) => 40 + (index % 7) * 25);
  const reorder = await drawGrid({ items, orderedBy: UP });
  await scrollTo(MIDDLE, 30);

  await reorder({ items: items.toReversed(), orderedBy: DOWN });

  await settled();
  endMotions();
  expect(topOf(MIDDLE)).toBeCloseTo(30, 0);
});

test("holds the row after a heading rather than the heading", async () => {
  const items = samples().map((sample) => ({
    ...sample,
    isHeading: sample.id === String(MIDDLE),
  }));
  const reorder = await drawGrid({ items, orderedBy: UP });
  await scrollTo(MIDDLE, 30);
  const place = topOf(MIDDLE + 1);

  await reorder({ items: items.toReversed(), orderedBy: DOWN });

  await settled();
  endMotions();
  expect(topOf(MIDDLE + 1)).toBeCloseTo(place, 0);
});

test("moves the rows around the one it holds under it", async () => {
  const items = samples();
  const reorder = await drawGrid({ items, orderedBy: UP });
  await scrollTo(MIDDLE, 30);

  await reorder({ items: items.toReversed(), orderedBy: DOWN });
  await expect.poll(() => motionsIn(document.body).length).toBeGreaterThan(0);

  const zOf = (id: number) => {
    const row = rowOf(id);
    return row === undefined ? undefined : getComputedStyle(row).zIndex;
  };
  expect(zOf(MIDDLE)).toBe("1");
  expect(zOf(MIDDLE + 1)).toBe("auto");
});

test("gives the focus back to a heading the new order moves, with no row to hold", async () => {
  const items = samples(6).map((sample) => ({
    ...sample,
    isHeading: sample.id === "0",
  }));
  const reorder = await drawGrid({ items, orderedBy: UP });
  window.scrollTo(0, 100);
  await settled();
  const button = rowOf(0)?.querySelector("button");
  button?.focus({ preventScroll: true });

  await reorder({ items: items.toReversed(), orderedBy: DOWN });

  await settled();
  expect(document.activeElement?.getAttribute("data-sample")).toBe("0");
});
