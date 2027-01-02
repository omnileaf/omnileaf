import { createRawSnippet } from "svelte";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { IOS_SEARCH_LOOK } from "#lib/search/search-look.ts";

import type { GridRows, Reveal } from "./grid-keys";
import VirtualGrid from "./VirtualGrid.svelte";

interface Sample {
  readonly id: string;
  readonly name: string;
}

type RowHeight = (row: number) => number;

const LABEL = "Samples";
const ROWS = 400;
const EVEN_ROW = 60;
const GAP = 10;
const STRIDE = EVEN_ROW + GAP;
const EDGE_LEFT = 5;
const MIDDLE_ROW = 200;
const FAR_ROW = 330;
const FRAMES_TO_SETTLE = 3;
const REST_MS = 400;
const KEPT_ITEMS = 5;
/** Where the page stops decides whether one more row of four reaches into the rows drawn. */
const ROW_MORE = 4;

const even: RowHeight = () => EVEN_ROW;
const uneven: RowHeight = (row) => [60, 60, 96][row % 3] ?? EVEN_ROW;

function samples(count: number): Sample[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index),
    name: `Sample ${String(index + 1)}`,
  }));
}

afterEach(() => {
  window.scrollTo(0, 0);
});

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

async function untilRested(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, REST_MS);
  });
  await settled();
}

function pressable(columns: number, heightOf: RowHeight) {
  return createRawSnippet((sample: () => Sample) => ({
    render: () => {
      const { id, name } = sample();
      const height = heightOf(Math.floor(Number(id) / columns));
      return `<button style="display: block; inline-size: 100%; block-size: ${String(height)}px">${name}</button>`;
    },
  }));
}

async function renderGrid({
  columns = 4,
  heightOf = even,
  items = samples(ROWS * columns),
  orderedBy,
  class: className,
}: {
  columns?: number;
  heightOf?: RowHeight;
  items?: readonly Sample[];
  orderedBy?: string;
  class?: string;
} = {}) {
  let reveal: Reveal | undefined;
  let rows: GridRows | undefined;
  const given = {
    items,
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    cell: pressable(columns, heightOf),
    style: styleOf(columns),
    orderedBy,
    class: className ?? "",
    onRevealReady: (ready: Reveal) => {
      reveal = ready;
    },
    onRowsReady: (ready: GridRows) => {
      rows = ready;
    },
  };
  const screen = await render(VirtualGrid<Sample>, given);
  const list = screen.getByRole("list", { name: LABEL }).element();
  await settled();
  const frame = list.parentElement;
  if (frame === null || reveal === undefined || rows === undefined) {
    throw new Error("the grid was never laid out");
  }
  return {
    list,
    frame,
    reveal,
    rows,
    leave: () => screen.unmount(),
    change: async (now: Partial<typeof given>) => {
      await screen.rerender({ ...given, ...now });
      await settled();
    },
  };
}

function styleOf(columns: number): string {
  return `gap: ${String(GAP)}px; grid-template-columns: repeat(${String(columns)}, minmax(0, 1fr))`;
}

async function scrolledToRow(row: number): Promise<void> {
  window.scrollTo(0, row * STRIDE);
  await settled();
}

function drawn(list: Element): HTMLElement[] {
  return [...list.children].filter((item) => item instanceof HTMLElement);
}

function inRun(list: Element): HTMLElement[] {
  return drawn(list).filter((item) => item.dataset.kept === undefined);
}

function kept(list: Element): HTMLElement[] {
  return drawn(list).filter((item) => item.dataset.kept !== undefined);
}

function namesOf(items: readonly HTMLElement[]): string[] {
  return items.map((item) => item.textContent);
}

function buttonOf(list: Element, index: number): HTMLElement {
  const button = [...list.querySelectorAll("button")].find(
    ({ textContent }) => textContent === `Sample ${String(index + 1)}`,
  );
  if (button === undefined) {
    throw new Error(`item ${String(index)} isn't drawn`);
  }
  return button;
}

function focusedName(): string | undefined {
  return document.activeElement?.closest("li")?.textContent;
}

interface Place {
  readonly name: string;
  readonly top: number;
  readonly left: number;
  readonly width: number;
}

function placesIn(frame: Element, items: readonly HTMLElement[]): Place[] {
  const grid = frame.getBoundingClientRect();
  return items.map((item) => {
    const { top, left, width } = item.getBoundingClientRect();
    return {
      name: item.textContent,
      top: Math.round(top - grid.top),
      left: Math.round(left - grid.left),
      width: Math.round(width),
    };
  });
}

function lengthOfPage(): number {
  return document.documentElement.scrollHeight;
}

for (const { columns, way, far } of [
  { columns: 4, way: "down", far: FAR_ROW },
  { columns: 4, way: "up", far: 0 },
  { columns: 1, way: "down", far: FAR_ROW },
  { columns: 1, way: "up", far: 0 },
]) {
  test(`keeps the focused item in its place, and the focus on it, while the page scrolls far ${way} in ${String(columns)} to a row`, async () => {
    const { list, frame } = await renderGrid({ columns });
    await scrolledToRow(MIDDLE_ROW);
    const index = (MIDDLE_ROW + 3) * columns + columns - 1;
    const focused = buttonOf(list, index);
    focused.focus();
    const [place] = placesIn(frame, [focused]);
    const length = lengthOfPage();

    await scrolledToRow(far);
    await untilRested();

    expect(document.activeElement).toBe(focused);
    expect(placesIn(frame, [focused])).toEqual([place]);
    expect(namesOf(inRun(list))).toContain(
      `Sample ${String(far * columns + 1)}`,
    );
    expect(kept(list).length).toBeLessThanOrEqual(5);
    expect(lengthOfPage()).toBe(length);
  });
}

test("leaves the items kept as they are while the page scrolls on, so they cost a flick nothing", async () => {
  const { list } = await renderGrid();
  await scrolledToRow(MIDDLE_ROW);
  buttonOf(list, (MIDDLE_ROW + 3) * 4).focus({ preventScroll: true });
  await scrolledToRow(FAR_ROW);
  const items = kept(list);
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => {
    changes.push(...records);
  });
  onTestFinished(() => {
    observer.disconnect();
  });
  for (const item of items) {
    observer.observe(item, { attributes: true, subtree: true });
  }

  for (const row of [FAR_ROW + 1, FAR_ROW + 4, FAR_ROW + 9]) {
    await scrolledToRow(row);
  }

  expect(kept(list)).toEqual(items);
  expect(items).not.toEqual([]);
  expect(
    [...changes, ...observer.takeRecords()].map(
      ({ attributeName }) => attributeName,
    ),
  ).toEqual([]);
});

test("draws the items kept where they stood", async () => {
  const { list, frame } = await renderGrid();
  await scrolledToRow(MIDDLE_ROW);
  buttonOf(list, (MIDDLE_ROW + 3) * 4 + 1).focus();
  const before = placesIn(frame, inRun(list));

  await scrolledToRow(FAR_ROW);

  const names = namesOf(kept(list));
  expect(names).toEqual(
    samples(ROWS * 4)
      .slice((MIDDLE_ROW + 3) * 4 - 1, (MIDDLE_ROW + 3) * 4 + 4)
      .map(({ name }) => name),
  );
  expect(placesIn(frame, kept(list))).toEqual(
    before.filter(({ name }) => names.includes(name)),
  );
});

function paddingOver(element: Element): number {
  return Number.parseFloat(getComputedStyle(element).paddingBlockStart);
}

/** What the list draws and how much room it leaves as the page goes through these rows, without the items kept for the focus. */
async function tripThrough(
  { list, frame }: { list: Element; frame: HTMLElement },
  rows: readonly number[],
) {
  const seen: unknown[] = [];
  for (const row of rows) {
    await scrolledToRow(row);
    seen.push({
      items: inRun(list).map((item) => [
        item.getAttribute("aria-posinset"),
        item.getAttribute("style"),
      ]),
      places: placesIn(frame, inRun(list)),
      before: paddingOver(frame) + paddingOver(list),
      size: getComputedStyle(frame).blockSize,
      scrolled: window.scrollY,
      length: lengthOfPage(),
    });
  }
  return seen;
}

for (const { heights, heightOf } of [
  { heights: "one height", heightOf: even },
  { heights: "different heights", heightOf: uneven },
]) {
  test(`scrolls the same way with a focused item far away as with none, through rows of ${heights}`, async () => {
    const grid = await renderGrid({ heightOf });
    const rows = [300, 301, 303, 306, 310, 320, 319, 317, 313, 308, 300];
    await tripThrough(grid, rows);
    await scrolledToRow(MIDDLE_ROW);
    const without = await tripThrough(grid, rows);
    await scrolledToRow(MIDDLE_ROW);
    buttonOf(grid.list, (MIDDLE_ROW + 3) * 4).focus({ preventScroll: true });

    const withFocus = await tripThrough(grid, rows);

    expect(kept(grid.list).length).toBeGreaterThan(0);
    expect(withFocus).toEqual(without);
  });
}

test("draws one run of items and nothing beside it while none of them has the focus", async () => {
  const outside = document.createElement("button");
  document.body.prepend(outside);
  onTestFinished(() => {
    outside.remove();
  });
  const { list } = await renderGrid();
  outside.focus({ preventScroll: true });

  for (const row of [0, MIDDLE_ROW, FAR_ROW, 1]) {
    await scrolledToRow(row);

    const places = drawn(list).map((item) => Number(item.ariaPosInSet));
    const [first = 0] = places;
    expect(places).toEqual(places.map((_, offset) => first + offset));
    expect(drawn(list).map((item) => item.getAttribute("style"))).toEqual(
      places.map(() => null),
    );
    expect(kept(list)).toEqual([]);
  }
});

test("brings a kept item of a list with rows of different heights back into the run where it stood", async () => {
  const { list, frame } = await renderGrid({ heightOf: uneven });
  await scrolledToRow(MIDDLE_ROW);
  const index = (MIDDLE_ROW + 3) * 4 + 2;
  buttonOf(list, index).focus({ preventScroll: true });
  await scrolledToRow(FAR_ROW);
  await untilRested();
  const [away] = placesIn(frame, [buttonOf(list, index)]);

  window.scrollTo(
    0,
    window.scrollY + buttonOf(list, index).getBoundingClientRect().top - 200,
  );
  await settled();

  expect(kept(list)).toEqual([]);
  const item = buttonOf(list, index);
  expect(item.getBoundingClientRect().top).toBeCloseTo(200, -1);
  expect(placesIn(frame, [item])[0]?.left).toBe(away?.left);
});

test("lets the items kept go once the focus leaves", async () => {
  const { list } = await renderGrid();
  const focused = buttonOf(list, 5);
  focused.focus();
  await scrolledToRow(FAR_ROW);
  expect(focused.isConnected).toBe(true);
  const scrolled = window.scrollY;

  focused.blur();
  await settled();

  expect(focused.isConnected).toBe(false);
  expect(kept(list)).toEqual([]);
  expect(window.scrollY).toBe(scrolled);
});

test("keeps the rows drawn ahead of a fast scroll only as long as the focus is on one of them", async () => {
  const { list } = await renderGrid();
  await scrolledToRow(MIDDLE_ROW);
  await untilRested();
  const atRest = drawn(list).length;
  for (let taken = 0; taken < 6; taken += 1) {
    window.scrollBy(0, Math.round(window.innerHeight * 0.45));
    await nextFrame();
    await nextFrame();
  }
  const ahead = drawn(list).at(-1)?.querySelector("button");
  ahead?.focus({ preventScroll: true });
  await untilRested();
  const withFocus = document.activeElement;
  const around = drawn(list).length;

  ahead?.blur();
  await untilRested();

  expect(withFocus).toBe(ahead);
  expect(around).toBeLessThanOrEqual(atRest + ROW_MORE + KEPT_ITEMS);
  expect(drawn(list).length).toBeLessThanOrEqual(atRest + ROW_MORE);
});

for (const { columns } of [{ columns: 4 }, { columns: 1 }]) {
  for (const { way, keys, by } of [
    { way: "next", keys: "{Tab}", by: 1 },
    { way: "last", keys: "{Shift>}{Tab}{/Shift}", by: -1 },
  ]) {
    test(`goes with the keyboard to the ${way} item from far away in ${String(columns)} to a row, and the page with it`, async () => {
      const { list } = await renderGrid({ columns });
      await scrolledToRow(MIDDLE_ROW);
      const index = (MIDDLE_ROW + 3) * columns;
      buttonOf(list, index).focus();
      await scrolledToRow(FAR_ROW);

      await userEvent.keyboard(keys);
      await settled();

      expect(focusedName()).toBe(`Sample ${String(index + 1 + by)}`);
      const { top = -1, bottom = Infinity } =
        document.activeElement?.getBoundingClientRect() ?? {};
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(window.innerHeight);
      expect(kept(list)).toEqual([]);
    });
  }
}

/** Keeps the page from drawing until it is let go, when it does all that waited for a frame. */
function holdFrames(): () => void {
  const draw = window.requestAnimationFrame.bind(window);
  const waiting: FrameRequestCallback[] = [];
  window.requestAnimationFrame = (work) => waiting.push(work);
  const release = (): void => {
    window.requestAnimationFrame = draw;
    for (const work of waiting.splice(0)) {
      draw(work);
    }
  };
  onTestFinished(release);
  return release;
}

test("goes on from item to item with the keyboard without waiting for a frame", async () => {
  const { list } = await renderGrid({ columns: 1 });
  buttonOf(list, 5).focus();
  await scrolledToRow(FAR_ROW);
  const names: (string | undefined)[] = [];
  const release = holdFrames();

  for (let pressed = 0; pressed < 6; pressed += 1) {
    await userEvent.keyboard("{Tab}");
    names.push(focusedName());
  }
  release();

  expect(names).toEqual(
    [7, 8, 9, 10, 11, 12].map((at) => `Sample ${String(at)}`),
  );
});

test("keeps the rows of one item at a time, the one focused last", async () => {
  const { list } = await renderGrid();
  buttonOf(list, 5).focus();
  await scrolledToRow(MIDDLE_ROW);

  buttonOf(list, (MIDDLE_ROW + 2) * 4).focus({ preventScroll: true });
  await scrolledToRow(FAR_ROW);

  expect(namesOf(kept(list))).toEqual(
    samples(ROWS * 4)
      .slice((MIDDLE_ROW + 2) * 4 - 2, (MIDDLE_ROW + 2) * 4 + 3)
      .map(({ name }) => name),
  );
});

test("says the right place of every item beside those kept", async () => {
  const { list } = await renderGrid();
  buttonOf(list, 5).focus();

  await scrolledToRow(FAR_ROW);

  expect(kept(list).length).toBeGreaterThan(0);
  expect(
    drawn(list).map((item) => `Sample ${String(item.ariaPosInSet)}`),
  ).toEqual(namesOf(drawn(list)));
});

/** Not every engine says that the focus has gone from an element taken off the page. */
function holdBackFocusOut(): void {
  const hold = (event: Event): void => {
    event.stopImmediatePropagation();
  };
  window.addEventListener("focusout", hold, { capture: true });
  onTestFinished(() => {
    window.removeEventListener("focusout", hold, { capture: true });
  });
}

for (const { where, isTold } of [
  { where: "on the screen", isTold: true },
  { where: "scrolled away", isTold: true },
  { where: "scrolled away", isTold: false },
]) {
  test(`keeps nothing of a focused item ${where} once it leaves the list, nor once it is back, ${isTold ? "told" : "not told"} that the focus went`, async () => {
    if (!isTold) {
      holdBackFocusOut();
    }
    const items = samples(ROWS * 4);
    const { list, change } = await renderGrid({ items });
    await scrolledToRow(MIDDLE_ROW);
    const index = (MIDDLE_ROW + 3) * 4;
    buttonOf(list, index).focus();
    if (where === "scrolled away") {
      await scrolledToRow(FAR_ROW);
      expect(kept(list).length).toBeGreaterThan(0);
    }

    await change({ items: items.filter((_, at) => at !== index) });

    expect(document.activeElement).toBe(document.body);
    expect(kept(list)).toEqual([]);

    await change({ items });
    await scrolledToRow(0);

    expect(kept(list)).toEqual([]);
  });
}

test("keeps the focus on an item, among its new neighbours, once the list is sorted the other way", async () => {
  const items = samples(ROWS * 4);
  const { list, change } = await renderGrid({ items, orderedBy: "up" });
  await scrolledToRow(MIDDLE_ROW);
  const index = (MIDDLE_ROW + 20) * 4;
  await scrolledToRow(MIDDLE_ROW + 18);
  buttonOf(list, index).focus({ preventScroll: true });
  await scrolledToRow(FAR_ROW);

  await change({ items: items.toReversed(), orderedBy: "down" });
  await untilRested();

  expect(focusedName()).toBe(`Sample ${String(index + 1)}`);
  const names = namesOf(drawn(list));
  const at = names.indexOf(`Sample ${String(index + 1)}`);
  expect(names.slice(at - 1, at + 2)).toEqual([
    `Sample ${String(index + 2)}`,
    `Sample ${String(index + 1)}`,
    `Sample ${String(index)}`,
  ]);
});

test("places the items kept anew once the list is laid out in other columns", async () => {
  const { list, frame, change } = await renderGrid();
  const index = 42;
  buttonOf(list, index).focus({ preventScroll: true });
  await scrolledToRow(FAR_ROW);

  await change({ style: styleOf(5) });
  await untilRested();

  const [item] = placesIn(frame, [buttonOf(list, index)]);
  const inFirstColumn = placesIn(frame, inRun(list)).filter(
    ({ left }) => left === 0,
  );
  expect(document.activeElement).toBe(buttonOf(list, index));
  expect(item?.top).toBe(Math.floor(index / 5) * STRIDE);
  expect(item?.width).toBe(inFirstColumn[0]?.width);
  expect(item?.left).toBe(
    Math.round((2 * (frame.getBoundingClientRect().width + GAP)) / 5),
  );
});

test("reveals and holds the right items beside those kept", async () => {
  const { list, reveal, rows } = await renderGrid();
  buttonOf(list, 5).focus();
  await scrolledToRow(MIDDLE_ROW);

  const shown = await reveal((MIDDLE_ROW + 1) * 4);
  const held = (MIDDLE_ROW + 40) * 4;
  await rows.keep({ key: String(held), topFor: () => 120 });

  expect(shown?.textContent).toBe(`Sample ${String((MIDDLE_ROW + 1) * 4 + 1)}`);
  expect(buttonOf(list, held).getBoundingClientRect().top).toBeCloseTo(120, 0);
  expect(kept(list).length).toBeGreaterThan(0);
});

function expectFocusInView(): void {
  const { top = -1, bottom = Infinity } =
    document.activeElement?.getBoundingClientRect() ?? {};
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeLessThanOrEqual(window.innerHeight);
}

test("keeps the rows of Search on iPhone and iPad in their plate as Tab goes on from a result far below", async () => {
  const { list } = await renderGrid({
    columns: 1,
    class: IOS_SEARCH_LOOK.grid,
  });
  await scrolledToRow(MIDDLE_ROW);
  buttonOf(list, MIDDLE_ROW + 3).focus();
  await scrolledToRow(0);

  await userEvent.keyboard("{Tab}");
  await settled();

  expect(list.scrollTop).toBe(0);
  expect(focusedName()).toBe(`Sample ${String(MIDDLE_ROW + 5)}`);
  expectFocusInView();
});

test("brings the next item into view with Tab after a long way up through rows taller than expected", async () => {
  const above = document.createElement("div");
  above.style.blockSize = "20000px";
  document.body.prepend(above);
  onTestFinished(() => {
    above.remove();
  });
  const top = (row: number): number =>
    above.getBoundingClientRect().bottom + window.scrollY + row * STRIDE;
  const { list } = await renderGrid({
    columns: 1,
    heightOf: (row) => (row > MIDDLE_ROW / 2 ? EVEN_ROW + 20 : EVEN_ROW),
  });
  window.scrollTo(0, top(0));
  await settled();
  buttonOf(list, 5).focus({ preventScroll: true });
  window.scrollTo(0, top(FAR_ROW));
  await settled();
  const nearest = top(MIDDLE_ROW / 2 + 20);
  while (window.scrollY > nearest) {
    window.scrollBy(0, -window.innerHeight / 2);
    await settled();
  }

  await userEvent.keyboard("{Tab}");
  await settled();
  await untilRested();

  expect(focusedName()).toBe("Sample 7");
  expectFocusInView();
});

for (const role of ["menu", "dialog", "alertdialog"]) {
  test(`keeps a focused item far away while a ${role} opened from it has the focus, and lets it go with the focus after`, async () => {
    const { list } = await renderGrid();
    const opener = buttonOf(list, 5);
    opener.focus();
    await scrolledToRow(FAR_ROW);
    const opened = document.createElement("div");
    opened.setAttribute("role", role);
    const choice = document.createElement("button");
    opened.append(choice);
    const elsewhere = document.createElement("button");
    document.body.append(opened, elsewhere);
    onTestFinished(() => {
      opened.remove();
      elsewhere.remove();
    });

    choice.focus({ preventScroll: true });
    await settled();
    const whileOpened = opener.isConnected;
    opener.focus({ preventScroll: true });
    await settled();
    const onceBack = opener.isConnected;
    choice.focus({ preventScroll: true });
    elsewhere.focus({ preventScroll: true });
    await settled();

    expect({ whileOpened, onceBack }).toEqual({
      whileOpened: true,
      onceBack: true,
    });
    expect(opener.isConnected).toBe(false);
    expect(kept(list)).toEqual([]);
  });
}

for (const { pressed, keys, popup, comes } of [
  {
    pressed: "Enter on a menu's button",
    keys: "{Enter}",
    popup: "menu",
    comes: true,
  },
  {
    pressed: "Space on a menu's button",
    keys: "[Space]",
    popup: "menu",
    comes: true,
  },
  {
    pressed: "Arrow Down on a menu's button",
    keys: "{ArrowDown}",
    popup: "menu",
    comes: true,
  },
  {
    pressed: "Enter on a dialog's button",
    keys: "{Enter}",
    popup: "dialog",
    comes: true,
  },
  {
    pressed: "Arrow Down on a dialog's button",
    keys: "{ArrowDown}",
    popup: "dialog",
    comes: false,
  },
  {
    pressed: "the Menu key",
    keys: "{ContextMenu}",
    popup: undefined,
    comes: true,
  },
  {
    pressed: "Shift F10",
    keys: "{Shift>}{F10}{/Shift}",
    popup: undefined,
    comes: true,
  },
  {
    pressed: "Enter on any other button",
    keys: "{Enter}",
    popup: undefined,
    comes: false,
  },
]) {
  test(`${comes ? "comes back to" : "stays away from"} a focused item far away for ${pressed}`, async () => {
    const { list } = await renderGrid();
    const focused = buttonOf(list, 5);
    if (popup !== undefined) {
      focused.ariaHasPopup = popup;
    }
    focused.focus();
    await scrolledToRow(FAR_ROW);
    let wasInView = false;
    focused.addEventListener("keydown", () => {
      wasInView = focused.getBoundingClientRect().bottom > 0;
    });

    await userEvent.keyboard(keys);
    await settled();

    expect(wasInView).toBe(comes);
    expect(kept(list).length > 0).toBe(!comes);
    expect(document.activeElement).toBe(focused);
  });
}

for (const { then, key, comes } of [
  { then: "", key: undefined, comes: true },
  {
    then: " unless another key is pressed in the list",
    key: "a",
    comes: false,
  },
]) {
  test(`brings the focused item back once a scroll still under way when its menu opened has carried it off${then}`, async () => {
    const { list } = await renderGrid();
    const focused = buttonOf(list, 5);
    focused.ariaHasPopup = "menu";
    focused.focus();
    await scrolledToRow(FAR_ROW);

    await userEvent.keyboard("{Enter}");
    await scrolledToRow(FAR_ROW);
    if (key !== undefined) {
      await userEvent.keyboard(key);
    }
    await untilRested();

    expect(focused.getBoundingClientRect().bottom > 0).toBe(comes);
  });
}

for (const { off, past, edge } of [
  { off: "1", past: GAP, edge: "top" },
  { off: "2", past: STRIDE + GAP, edge: "top" },
  { off: "all but its edge", past: -EDGE_LEFT, edge: "top" },
  { off: "1", past: GAP, edge: "bottom" },
  { off: "2", past: STRIDE + GAP, edge: "bottom" },
  { off: "all but its edge", past: -EDGE_LEFT, edge: "bottom" },
]) {
  test(`brings a focused item ${off} past the ${edge} of the screen back for its menu`, async () => {
    const { list } = await renderGrid({ columns: 1 });
    await scrolledToRow(MIDDLE_ROW);
    const focused = buttonOf(list, MIDDLE_ROW + 3);
    focused.focus({ preventScroll: true });
    const { top, bottom } = focused.getBoundingClientRect();
    window.scrollBy(
      0,
      edge === "top" ? bottom + past : top - window.innerHeight - past,
    );
    await settled();
    await untilRested();
    const isInRun = inRun(list).some((item) => item.contains(focused));

    let isInViewForMenu = false;
    focused.addEventListener("keydown", () => {
      const box = focused.getBoundingClientRect();
      isInViewForMenu = box.top >= 0 && box.bottom <= window.innerHeight;
    });

    await userEvent.keyboard("{ContextMenu}");

    expect(isInRun).toBe(true);
    expect(isInViewForMenu).toBe(true);
  });
}

for (const { then, carriedOn, comes } of [
  { then: "", carriedOn: () => undefined, comes: true },
  {
    then: " unless the reader turns the wheel",
    carriedOn: () => new WheelEvent("wheel", { bubbles: true, deltaY: 100 }),
    comes: false,
  },
  {
    then: " unless the reader takes hold of the page",
    carriedOn: () => new PointerEvent("pointerdown", { bubbles: true }),
    comes: false,
  },
]) {
  test(`brings the item Tab went to back once a scroll still under way has carried it off${then}`, async () => {
    const { list } = await renderGrid({ columns: 1 });
    buttonOf(list, 5).focus();
    await scrolledToRow(FAR_ROW);

    await userEvent.keyboard("{Tab}");
    await scrolledToRow(FAR_ROW);
    const reader = carriedOn();
    if (reader !== undefined) {
      list.dispatchEvent(reader);
    }
    await untilRested();

    expect(focusedName()).toBe("Sample 7");
    const { bottom = 0 } =
      document.activeElement?.getBoundingClientRect() ?? {};
    expect(bottom > 0).toBe(comes);
  });
}

for (const { how, keys, popup } of [
  { how: "Tab went to", keys: "{Tab}", popup: null },
  { how: "a sheet opened from", keys: "{Enter}", popup: "dialog" },
]) {
  test(`brings the item ${how} back once a scroll has left only its edge on the screen`, async () => {
    const { list } = await renderGrid({ columns: 1 });
    const pressed = buttonOf(list, 5);
    pressed.ariaHasPopup = popup;
    pressed.focus();
    await scrolledToRow(FAR_ROW);

    await userEvent.keyboard(keys);
    const focused = document.activeElement;
    window.scrollBy(
      0,
      (focused?.getBoundingClientRect().bottom ?? 0) - EDGE_LEFT,
    );
    await settled();
    await untilRested();

    expect(document.activeElement).toBe(focused);
    expect(focused?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  });
}

test("leaves the page where Tab put it while the next item is in view", async () => {
  const { list } = await renderGrid({ columns: 1 });
  await scrolledToRow(MIDDLE_ROW);
  buttonOf(list, MIDDLE_ROW + 3).focus({ preventScroll: true });

  await userEvent.keyboard("{Tab}");
  const scrolled = window.scrollY;
  await untilRested();

  expect(focusedName()).toBe(`Sample ${String(MIDDLE_ROW + 5)}`);
  expect(window.scrollY).toBe(scrolled);
});

/** Follows which listeners for these events stay on the page. */
function listenersLeft(...types: string[]): () => string[] {
  const left: { type: string; listener: unknown }[] = [];
  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  onTestFinished(() => {
    added.mockRestore();
    removed.mockRestore();
  });
  return () => {
    left.splice(0, left.length);
    const calls = [
      ...added.mock.calls.map(([type, listener], at) => ({
        type,
        listener,
        isAdded: true,
        order: added.mock.invocationCallOrder[at] ?? 0,
      })),
      ...removed.mock.calls.map(([type, listener], at) => ({
        type,
        listener,
        isAdded: false,
        order: removed.mock.invocationCallOrder[at] ?? 0,
      })),
    ].toSorted((one, other) => one.order - other.order);
    for (const { type, listener, isAdded } of calls) {
      const at = left.findIndex(
        (one) => one.type === type && one.listener === listener,
      );
      if (isAdded && at === -1) {
        left.push({ type, listener });
      } else if (!isAdded && at !== -1) {
        left.splice(at, 1);
      }
    }
    return left.map(({ type }) => type).filter((type) => types.includes(type));
  };
}

test("waits for the focus to move on only once while a menu is open and the rows are held in place under it", async () => {
  const { list, rows } = await renderGrid();
  const opener = buttonOf(list, 5);
  opener.focus();
  await scrolledToRow(FAR_ROW);
  const opened = document.createElement("div");
  opened.setAttribute("role", "menu");
  const choice = document.createElement("button");
  opened.append(choice);
  document.body.append(opened);
  onTestFinished(() => {
    opened.remove();
  });
  const left = listenersLeft("focusin");

  choice.focus({ preventScroll: true });
  await rows.keep({ key: String(FAR_ROW * 4), topFor: () => 120 });

  expect(document.activeElement).toBe(choice);
  expect(left()).toEqual(["focusin"]);
});

test("stops waiting for the scroll and for the focus once the list goes", async () => {
  const { list, leave } = await renderGrid();
  const opener = buttonOf(list, 5);
  opener.ariaHasPopup = "menu";
  opener.focus();
  await scrolledToRow(FAR_ROW);
  await untilRested();
  const opened = document.createElement("div");
  opened.setAttribute("role", "menu");
  const choice = document.createElement("button");
  opened.append(choice);
  document.body.append(opened);
  onTestFinished(() => {
    opened.remove();
  });
  const left = listenersLeft("focusin", "wheel", "pointerdown");

  await userEvent.keyboard("{Enter}");
  choice.focus({ preventScroll: true });
  const whileOpened = left();
  await leave();

  expect(whileOpened.toSorted()).toEqual(["focusin", "pointerdown", "wheel"]);
  expect(left()).toEqual([]);
});

test("lets the items of a list inside a dialog go once the focus leaves it for the rest of that dialog", async () => {
  const { list, frame } = await renderGrid();
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  const beside = document.createElement("button");
  frame.before(dialog);
  dialog.append(frame, beside);
  onTestFinished(() => {
    dialog.replaceWith(frame);
  });
  const focused = buttonOf(list, 5);
  focused.focus();
  await scrolledToRow(FAR_ROW);

  beside.focus({ preventScroll: true });
  await settled();

  expect(focused.isConnected).toBe(false);
});

test("keeps the focused item far away while the reader is in another window", async () => {
  const { list } = await renderGrid();
  const focused = buttonOf(list, 5);
  focused.focus();
  await scrolledToRow(FAR_ROW);
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  onTestFinished(() => {
    hasFocus.mockRestore();
  });

  focused.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await settled();

  expect(document.activeElement).toBe(focused);
  expect(kept(list).length).toBeGreaterThan(0);
});
