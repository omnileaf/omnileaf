import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followFontScale, SYSTEM_FONT_SCALE } from "#lib/page/display-modes.ts";

import DroppedGridHarness from "./DroppedGridHarness.svelte";
import { jumpToTop } from "./go-to-top";
import type { GridRows, Reveal } from "./grid-keys";
import { drawnAt, scaledDown } from "./scaled-down";
import { onceScrollRests } from "./scroll-rest";
import VirtualGrid from "./VirtualGrid.svelte";

interface Sample {
  readonly id: string;
  readonly name: string;
}

const TEN_THOUSAND = 10_000;
const COLUMNS = 4;
const LABEL = "Samples";
const FRAMES_TO_SETTLE = 3;

const cell = createRawSnippet((sample: () => Sample) => ({
  render: () => `<p class="block-row">${sample().name}</p>`,
}));

const squareCell = createRawSnippet((sample: () => Sample) => ({
  render: () => `<p class="aspect-square">${sample().name}</p>`,
}));

function samples(count: number): Sample[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index),
    name: `Sample ${String(index + 1)}`,
  }));
}

afterEach(() => {
  window.scrollTo(0, 0);
});

async function renderGrid(
  count: number,
  options: {
    isComplete?: boolean;
    total?: number;
    onNearEnd?: () => void;
    cell?: typeof cell;
    baseElement?: HTMLElement;
    trailingGap?: "kept" | "dropped";
  } = {},
) {
  const screen = await render(
    VirtualGrid<Sample>,
    {
      items: samples(count),
      key: (sample: Sample) => sample.id,
      label: LABEL,
      isComplete: options.isComplete ?? true,
      ...(options.total === undefined ? {} : { total: options.total }),
      ...(options.onNearEnd === undefined
        ? {}
        : { onNearEnd: options.onNearEnd }),
      cell: options.cell ?? cell,
      class: "grid-cols-4 gap-lg",
      ...(options.trailingGap === undefined
        ? {}
        : { trailingGap: options.trailingGap }),
    },
    { baseElement: options.baseElement ?? document.body },
  );
  const list = screen.getByRole("list", { name: LABEL });
  await expect.element(list.getByRole("listitem").first()).toBeVisible();
  await nextFrame();
  return { screen, list };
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

test("lays out only the rows near the screen out of ten thousand items", async () => {
  const { list } = await renderGrid(TEN_THOUSAND);

  const laidOut = list.getByRole("listitem").elements().length;

  expect(laidOut).toBeGreaterThan(0);
  expect(laidOut).toBeLessThan(TEN_THOUSAND / 50);
});

test("makes room for every row, so the page scrolls as far as the last", async () => {
  const { list } = await renderGrid(TEN_THOUSAND);
  const item = list.getByRole("listitem").first().element();
  const rowHeight = item.getBoundingClientRect().height;

  const pageHeight = document.documentElement.scrollHeight;

  expect(pageHeight).toBeGreaterThan((TEN_THOUSAND / COLUMNS) * rowHeight);
});

test("lays out the rows scrolled to", async () => {
  const { list } = await renderGrid(TEN_THOUSAND);

  window.scrollTo(0, document.documentElement.scrollHeight / 2);
  await nextFrame();
  await nextFrame();

  const middle = list.getByText("Sample 5001", { exact: true });
  await expect.element(middle).toBeInTheDocument();
  expect(list.getByText("Sample 1", { exact: true }).elements()).toHaveLength(
    0,
  );
});

test("lays out the rows again once its items are laid out in more columns", async () => {
  const { screen, list } = await renderGrid(TEN_THOUSAND);
  await settled();
  const before = list.getByRole("listitem").elements().length;

  await screen.rerender({ class: "grid-cols-8 gap-lg" });

  await expect
    .poll(() => list.getByRole("listitem").elements().length)
    .toBe(before * 2);
});

test("fills the screen again once its styles lay items as tall as they are wide out in more columns", async () => {
  const { list } = await renderGrid(TEN_THOUSAND, { cell: squareCell });
  await settled();

  list.element().style.gridTemplateColumns = "repeat(8, minmax(0, 1fr))";

  await expect
    .poll(() => {
      const items = list.getByRole("listitem").elements();
      return items.at(-1)?.getBoundingClientRect().bottom ?? 0;
    })
    .toBeGreaterThanOrEqual(window.innerHeight);
  const first = list.getByRole("listitem").first().element();
  const rowGap = Number.parseFloat(getComputedStyle(list.element()).rowGap);
  const room = list
    .element()
    .parentElement?.style.getPropertyValue("--rows-size");
  expect(room).toBe(
    `${String((TEN_THOUSAND / 8) * (first.getBoundingClientRect().height + rowGap))}px`,
  );
});

interface Rows {
  readonly isHeld?: () => boolean;
  readonly items: readonly Sample[];
  readonly cell: typeof cell;
  readonly class?: string;
  readonly itemClass?: string;
  readonly isHeading?: (sample: Sample) => boolean;
  readonly itemRole?: (sample: Sample) => "listitem" | "presentation";
  readonly onRevealReady?: (reveal: Reveal) => void;
  readonly onColumns?: (columns: number) => void;
  readonly baseElement?: HTMLElement;
}

async function renderRows({ baseElement = document.body, ...props }: Rows) {
  const screen = await render(
    VirtualGrid<Sample>,
    {
      key: (sample: Sample) => sample.id,
      label: LABEL,
      isComplete: true,
      class: "grid-cols-1",
      ...props,
    },
    { baseElement },
  );
  const list = screen.getByRole("list", { name: LABEL });
  await expect.element(list.getByRole("listitem").first()).toBeVisible();
  await settled();
  const frame = list.element().parentElement;
  if (frame === null) {
    throw new Error("the list has no frame");
  }
  return { screen, list, frame };
}

const SEPARATED_ROWS = {
  columns: 1,
  class: "grid-cols-1",
  itemClass: "border-be-8 border-solid last:border-be-0",
} as const;

const SEPARATED_PAIRS = {
  columns: 2,
  class: "grid-cols-2",
  itemClass: "border-be-8 border-solid [&:nth-last-child(-n+2)]:border-be-0",
} as const;

async function renderSeparatedRows(
  rows: number,
  {
    columns,
    ...layout
  }: typeof SEPARATED_ROWS | typeof SEPARATED_PAIRS = SEPARATED_ROWS,
) {
  const { list, frame } = await renderRows({
    items: samples(rows * columns),
    cell,
    ...layout,
  });
  const room = frame.getBoundingClientRect().height;
  return { list, frame, room, stride: room / rows };
}

function addSpace(place: "before" | "after", height: number): HTMLDivElement {
  const space = document.createElement("div");
  space.style.blockSize = `${String(height)}px`;
  document.body[place === "before" ? "prepend" : "append"](space);
  onTestFinished(() => {
    space.remove();
  });
  return space;
}

test("keeps the room of every row once only the last few, the last with no separator, are laid out", async () => {
  const rows = 10;
  const { list, frame, room, stride } = await renderSeparatedRows(rows);
  addSpace("after", room * 4);

  window.scrollTo(0, frame.offsetTop + (rows + 1.5) * stride);
  await expect
    .poll(() => list.getByText("Sample 1", { exact: true }).elements())
    .toHaveLength(0);
  await settled();

  expect(frame.getBoundingClientRect().height).toBe(room);
});

test("keeps the room of every row once only the first few are laid out below the screen", async () => {
  const { list, frame, room, stride } = await renderSeparatedRows(3);

  addSpace(
    "before",
    window.innerHeight + 1.5 * stride - frame.getBoundingClientRect().top,
  );
  window.dispatchEvent(new Event("resize"));
  await expect
    .poll(() => list.getByText("Sample 3", { exact: true }).elements())
    .toHaveLength(0);
  await settled();

  expect(frame.getBoundingClientRect().height).toBe(room);
});

test("keeps the room of every row once only the last, which has no separator, is laid out in a grid", async () => {
  const rows = 10;
  const { list, frame, room, stride } = await renderSeparatedRows(
    rows,
    SEPARATED_PAIRS,
  );
  addSpace("after", room * 4);

  window.scrollTo(0, frame.offsetTop + (rows + 1.5) * stride);
  await expect
    .poll(() => list.getByRole("listitem").elements().length)
    .toBe(SEPARATED_PAIRS.columns);
  await settled();

  expect(frame.getBoundingClientRect().height).toBe(room);
});

test("keeps the room of every row once only the first is laid out below the screen in a grid", async () => {
  const { list, frame, room, stride } = await renderSeparatedRows(
    3,
    SEPARATED_PAIRS,
  );

  addSpace(
    "before",
    window.innerHeight + 1.5 * stride - frame.getBoundingClientRect().top,
  );
  window.dispatchEvent(new Event("resize"));
  await expect
    .poll(() => list.getByRole("listitem").elements().length)
    .toBe(SEPARATED_PAIRS.columns);
  await settled();

  expect(frame.getBoundingClientRect().height).toBe(room);
});

test("measures its one row again once the row grows", async () => {
  const { list } = await renderGrid(2);
  await settled();
  const frame = list.element().parentElement;
  const before = frame?.getBoundingClientRect().height ?? 0;

  list.element().style.rowGap = "0px";
  for (const item of list.getByRole("listitem").elements()) {
    item.style.blockSize = `${String(before * 2)}px`;
  }

  await expect
    .poll(() => frame?.getBoundingClientRect().height)
    .toBeGreaterThan(before);
});

test("gives each item its place in the whole list", async () => {
  const { list } = await renderGrid(TEN_THOUSAND);

  const first = list.getByRole("listitem").first();

  await expect.element(first).toHaveAttribute("aria-posinset", "1");
  await expect
    .element(first)
    .toHaveAttribute("aria-setsize", String(TEN_THOUSAND));
});

test("leaves the size of the list unknown while more items may come", async () => {
  const { list } = await renderGrid(8, { isComplete: false });

  const first = list.getByRole("listitem").first();

  await expect.element(first).toHaveAttribute("aria-setsize", "-1");
});

test("asks for more items once the screen nears the last row", async () => {
  const onNearEnd = vi.fn();

  await renderGrid(8, { isComplete: false, onNearEnd });

  await expect.poll(() => onNearEnd.mock.calls.length).toBeGreaterThan(0);
});

test("asks for nothing more far from the last row", async () => {
  const onNearEnd = vi.fn();

  await renderGrid(TEN_THOUSAND, { isComplete: false, onNearEnd });
  await nextFrame();

  expect(onNearEnd).not.toHaveBeenCalled();
});

test("asks for nothing more once the list is complete", async () => {
  const onNearEnd = vi.fn();

  await renderGrid(8, { isComplete: true, onNearEnd });
  await nextFrame();

  expect(onNearEnd).not.toHaveBeenCalled();
});

test("tells its columns before the next frame once its style asks for more covers in a row", async () => {
  const perRow = (count: number) =>
    [
      `--phone-covers-per-row: ${String(count)}`,
      `--tablet-covers-per-row: ${String(count)}`,
      `--desktop-covers-per-row: ${String(count)}`,
    ].join("; ");
  const onColumns = vi.fn<(columns: number) => void>();
  const screen = await render(VirtualGrid<Sample>, {
    items: samples(TEN_THOUSAND),
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    onColumns,
    cell,
    class: "grid-cols-covers-per-row",
    style: perRow(2),
  });
  await settled();

  await screen.rerender({ style: perRow(3) });

  expect(onColumns).toHaveBeenLastCalledWith(3);
});

test("makes room for every item of the total it was told, though fewer have come", async () => {
  const { list } = await renderGrid(400, {
    isComplete: false,
    total: TEN_THOUSAND,
  });
  const item = list.getByRole("listitem").first().element();
  const rowHeight = item.getBoundingClientRect().height;

  const pageHeight = document.documentElement.scrollHeight;

  expect(pageHeight).toBeGreaterThan((TEN_THOUSAND / COLUMNS) * rowHeight);
  await expect
    .element(list.getByRole("listitem").first())
    .toHaveAttribute("aria-setsize", String(TEN_THOUSAND));
});

test("asks for more items once the rows scrolled to lie past those that have come", async () => {
  const onNearEnd = vi.fn();
  await renderGrid(400, {
    isComplete: false,
    total: TEN_THOUSAND,
    onNearEnd,
  });
  await settled();
  const beforeScrolling = onNearEnd.mock.calls.length;

  window.scrollTo(0, document.documentElement.scrollHeight / 2);

  await expect
    .poll(() => onNearEnd.mock.calls.length)
    .toBeGreaterThan(beforeScrolling);
  expect(beforeScrolling).toBe(0);
});

test("leaves the size unknown when told a total smaller than the items that have come", async () => {
  const { list } = await renderGrid(8, { isComplete: false, total: 0 });

  await expect
    .element(list.getByRole("listitem").first())
    .toHaveAttribute("aria-setsize", "-1");
});

async function renderListbox(listbox: {
  onChoose: (item: Sample) => void;
  onActivate?: (item: Sample) => void;
}) {
  const screen = await render(VirtualGrid<Sample>, {
    items: samples(4),
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    cell,
    class: "grid-cols-4 gap-lg",
    listbox: { id: "samples", activeKey: undefined, ...listbox },
  });
  const options = screen.getByRole("option");
  await expect.element(options.first()).toBeVisible();
  return options;
}

function mouseDownOn(option: Element): MouseEvent {
  const press = new MouseEvent("mousedown", {
    bubbles: true,
    cancelable: true,
  });
  option.dispatchEvent(press);
  return press;
}

test("chooses an item on a click and activates it on a double click", async () => {
  const onChoose = vi.fn();
  const onActivate = vi.fn();
  const options = await renderListbox({ onChoose, onActivate });

  await options.nth(1).dblClick();

  expect(onChoose.mock.calls.map(([sample]) => (sample as Sample).id)).toEqual([
    "1",
    "1",
  ]);
  expect(
    onActivate.mock.calls.map(([sample]) => (sample as Sample).id),
  ).toEqual(["1"]);
});

test("keeps focus where it was when an item is pressed, once items can be activated", async () => {
  const options = await renderListbox({
    onChoose: () => undefined,
    onActivate: () => undefined,
  });

  const press = mouseDownOn(options.nth(0).element());

  expect(press.defaultPrevented).toBe(true);
});

test("leaves the press of an item alone when items cannot be activated", async () => {
  const options = await renderListbox({ onChoose: () => undefined });

  const press = mouseDownOn(options.nth(0).element());

  expect(press.defaultPrevented).toBe(false);
});

const HEADING_EVERY = 3;

function withHeadings(count: number): Sample[] {
  return samples(count).map((sample, index) =>
    index % HEADING_EVERY === 0
      ? { id: `heading-${sample.id}`, name: `Heading ${String(index)}` }
      : sample,
  );
}

async function renderWithHeadings(count: number) {
  let reveal: ((index: number) => Promise<HTMLElement | undefined>) | undefined;
  const screen = await render(VirtualGrid<Sample>, {
    items: withHeadings(count),
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    cell,
    class: "grid-cols-1",
    itemRole: (sample: Sample) =>
      sample.id.startsWith("heading-") ? "presentation" : "listitem",
    onRevealReady: (
      ready: (index: number) => Promise<HTMLElement | undefined>,
    ) => {
      reveal = ready;
    },
  });
  const list = screen.getByRole("list", { name: LABEL });
  await expect.element(list.getByRole("listitem").first()).toBeVisible();
  return { list, reveal: () => reveal };
}

test("numbers only the items, leaving rows shown as presentation out", async () => {
  const { list } = await renderWithHeadings(6);

  const items = list.getByRole("listitem").elements();

  expect(
    items.map((item) => [
      item.textContent,
      item.getAttribute("aria-posinset"),
      item.getAttribute("aria-setsize"),
    ]),
  ).toEqual([
    ["Sample 2", "1", "4"],
    ["Sample 3", "2", "4"],
    ["Sample 5", "3", "4"],
    ["Sample 6", "4", "4"],
  ]);
});

test("reveals the item at an index that comes after a presentation row", async () => {
  const { reveal } = await renderWithHeadings(6);

  const shown = await reveal()?.(4);

  expect(shown?.textContent).toBe("Sample 5");
});

const ROW_HEIGHT = 72;
const HEADING_HEIGHT = 44;
const RUN_LENGTH = 12;
const RUNS = 300;
const SCROLLER_HEIGHT = 400;

const isRunHeading = (sample: Sample) =>
  Number(sample.id) % (RUN_LENGTH + 1) === 0;

const runCell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    isRunHeading(sample())
      ? `<h3 style="block-size: ${String(HEADING_HEIGHT)}px">${sample().name}</h3>`
      : `<p style="block-size: ${String(ROW_HEIGHT)}px">${sample().name}</p>`,
}));

const RUN_ITEMS = samples(RUNS * (RUN_LENGTH + 1));

function expectedTopOf(index: number): number {
  const headings = Math.ceil(index / (RUN_LENGTH + 1));
  return headings * HEADING_HEIGHT + (index - headings) * ROW_HEIGHT;
}

function renderRuns(
  onRevealReady?: (reveal: Reveal) => void,
  baseElement: HTMLElement = document.body,
) {
  return renderRows({
    items: RUN_ITEMS,
    cell: runCell,
    isHeading: isRunHeading,
    itemRole: (sample: Sample) =>
      isRunHeading(sample) ? "presentation" : "listitem",
    ...(onRevealReady === undefined ? {} : { onRevealReady }),
    baseElement,
  });
}

test("makes room for every row and every shorter heading row", async () => {
  const { frame } = await renderRuns();

  expect(frame.getBoundingClientRect().height).toBe(
    expectedTopOf(RUN_ITEMS.length),
  );
});

test("lays out a row far down at its own place below the shorter headings", async () => {
  const { list, frame } = await renderRuns();
  const far = 2000;

  window.scrollTo(
    0,
    frame.getBoundingClientRect().top + window.scrollY + expectedTopOf(far),
  );
  await settled();

  const row = list.getByText(`Sample ${String(far + 1)}`, { exact: true });
  await expect.element(row).toBeInTheDocument();
  expect(
    row.element().getBoundingClientRect().top -
      frame.getBoundingClientRect().top,
  ).toBe(expectedTopOf(far));
});

test("keeps each heading row at its own height", async () => {
  const { list } = await renderRuns();

  const heading = list.getByText("Sample 14", { exact: true }).element();

  expect(heading.closest("li")?.getBoundingClientRect().height).toBe(
    HEADING_HEIGHT,
  );
});

function appendScroller(): HTMLDivElement {
  const scroller = document.createElement("div");
  scroller.style.cssText = `block-size: ${String(SCROLLER_HEIGHT)}px; overflow-y: auto`;
  document.body.append(scroller);
  onTestFinished(() => {
    scroller.remove();
  });
  return scroller;
}

test("brings a row far down into view when revealed", async () => {
  const scroller = appendScroller();
  let reveal: Reveal | undefined;
  await renderRuns((ready) => {
    reveal = ready;
  }, scroller);
  const far = 3000;

  const revealed = await reveal?.(far);

  expect(revealed?.textContent).toBe(`Sample ${String(far + 1)}`);
  const view = scroller.getBoundingClientRect();
  const box = revealed?.getBoundingClientRect();
  expect(box?.top).toBeGreaterThanOrEqual(view.top);
  expect(box?.bottom).toBeLessThanOrEqual(view.bottom);
});

test("stays at the row revealed when the page got shorter after a jump to its top", async () => {
  const scroller = appendScroller();
  let reveal: Reveal | undefined;
  await renderRuns((ready) => {
    reveal = ready;
  }, scroller);
  const below = document.createElement("div");
  below.style.blockSize = `${String(ROW_HEIGHT)}px`;
  scroller.append(below);

  jumpToTop(scroller);
  below.remove();
  await reveal?.(3000);
  const revealedAt = scroller.scrollTop;
  await new Promise<void>((resolve) => {
    onceScrollRests(resolve);
  });
  await settled();

  expect(revealedAt).toBeGreaterThan(0);
  expect(scroller.scrollTop).toBe(revealedAt);
});

const SHORT_ROW = 56;
const TALL_ROW = 88;
const GROWN_ROW = 120;
const MIXED_PATTERN = 3;

const isTallRow = (sample: Sample) =>
  Number(sample.id) % MIXED_PATTERN === MIXED_PATTERN - 1;

const mixedCell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<p style="block-size: ${String(isTallRow(sample()) ? TALL_ROW : SHORT_ROW)}px">${sample().name}</p>`,
}));

function mixedTopOf(index: number): number {
  const talls = Math.floor(index / MIXED_PATTERN);
  return talls * TALL_ROW + (index - talls) * SHORT_ROW;
}

const shortCell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<p data-sample="${sample().id}" style="block-size: ${String(SHORT_ROW)}px">${sample().name}</p>`,
}));

function growRow(index: number): void {
  const grown = document.createElement("style");
  grown.textContent = `[data-sample="${String(index)}"] { block-size: ${String(GROWN_ROW)}px !important; }`;
  document.head.append(grown);
  onTestFinished(() => {
    grown.remove();
  });
}

function renderStackedRows(count: number, rowCell = mixedCell) {
  return renderRows({ items: samples(count), cell: rowCell });
}

async function scrollToEnd(): Promise<void> {
  let height: number;
  do {
    height = document.documentElement.scrollHeight;
    window.scrollTo(0, height);
    await settled();
  } while (document.documentElement.scrollHeight !== height);
}

test("makes room for single-column rows of different heights at the sum of their heights", async () => {
  const rows = 9;

  const { frame } = await renderStackedRows(rows);

  expect(frame.getBoundingClientRect().height).toBe(mixedTopOf(rows));
});

test("leaves no blank space after the last of many rows of different heights", async () => {
  const { list, frame } = await renderStackedRows(3000);

  await scrollToEnd();

  const last = list.getByText("Sample 3000", { exact: true });
  await expect.element(last).toBeInTheDocument();
  expect(last.element().closest("li")?.getBoundingClientRect().bottom).toBe(
    frame.getBoundingClientRect().bottom,
  );
});

test("keeps the row at the top of the screen in place when a row above it grows", async () => {
  const { list, frame } = await renderStackedRows(3000, shortCell);
  const atTop = 30;
  window.scrollTo(
    0,
    frame.getBoundingClientRect().top + window.scrollY + atTop * SHORT_ROW,
  );
  await settled();
  const row = list.getByText(`Sample ${String(atTop + 1)}`, { exact: true });
  const before = row.element().getBoundingClientRect().top;

  growRow(atTop - 2);
  await settled();

  expect(row.element().getBoundingClientRect().top).toBe(before);
});

const WIDE_ROW = 100;
const NARROW_ROW = 60;

const restyledCell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<p style="block-size: var(--row-under-test)">${sample().name}</p>`,
}));

function layOutRows(height: number, width: string): void {
  document.documentElement.style.setProperty(
    "--row-under-test",
    `${String(height)}px`,
  );
  document.body.style.inlineSize = width;
}

async function renderedDeepInTallRows(isHeld: boolean) {
  layOutRows(WIDE_ROW, "300px");
  onTestFinished(() => {
    document.documentElement.style.removeProperty("--row-under-test");
    document.body.style.removeProperty("inline-size");
  });
  const { list, frame } = await renderRows({
    items: samples(3000),
    cell: restyledCell,
    isHeld: () => isHeld,
  });
  const atTop = 2900;
  window.scrollTo(
    0,
    frame.getBoundingClientRect().top + window.scrollY + atTop * WIDE_ROW,
  );
  await settled();
  return {
    row: list.getByText(`Sample ${String(atTop + 1)}`, { exact: true }),
  };
}

test("keeps the row at the top in place when every row grows shorter and the page with them", async () => {
  const { row } = await renderedDeepInTallRows(false);
  const before = row.element().getBoundingClientRect().top;

  layOutRows(NARROW_ROW, "250px");
  await settled();

  expect(row.element().getBoundingClientRect().top).toBeCloseTo(before, 0);
});

test("leaves the page where the browser puts it when something else holds it", async () => {
  await renderedDeepInTallRows(true);

  layOutRows(NARROW_ROW, "250px");
  await settled();

  const furthest = document.documentElement.scrollHeight - window.innerHeight;
  expect(Math.abs(window.scrollY - furthest)).toBeLessThanOrEqual(1);
});

function unhandledRejections(): unknown[] {
  const reasons: unknown[] = [];
  const record = (event: PromiseRejectionEvent) => {
    reasons.push(event.reason);
    event.preventDefault();
  };
  window.addEventListener("unhandledrejection", record);
  onTestFinished(() => {
    window.removeEventListener("unhandledrejection", record);
  });
  return reasons;
}

test("stops looking at its rows once taken down while a grown row moves them", async () => {
  const rejections = unhandledRejections();
  const { screen, frame } = await renderStackedRows(3000, shortCell);
  const atTop = 30;
  window.scrollTo(
    0,
    frame.getBoundingClientRect().top + window.scrollY + atTop * SHORT_ROW,
  );
  await settled();
  const takeDown = new MutationObserver(() => {
    takeDown.disconnect();
    void screen.unmount();
  });
  takeDown.observe(frame, { attributeFilter: ["style"] });

  growRow(atTop - 2);
  await settled();

  expect(rejections).toEqual([]);
});

test("reveals nothing once taken down", async () => {
  let reveal: Reveal | undefined;
  const { screen } = await renderRuns((ready) => {
    reveal = ready;
  });
  await screen.unmount();
  const far = 3000;

  const revealed = await reveal?.(far);

  expect(revealed).toBeUndefined();
});

test("reveals nothing once taken down while bringing the row into view", async () => {
  const rejections = unhandledRejections();
  const scroller = appendScroller();
  let reveal: Reveal | undefined;
  const { screen, frame } = await renderRuns((ready) => {
    reveal = ready;
  }, scroller);
  const takeDown = new MutationObserver(() => {
    takeDown.disconnect();
    void screen.unmount();
  });
  takeDown.observe(frame, { attributeFilter: ["style"] });
  const far = 3000;

  const revealed = await reveal?.(far);

  expect(revealed).toBeUndefined();
  expect(rejections).toEqual([]);
});

const SCROLL_STEP = 20;
const FRAMES_SCROLLED = 30;
const FAR_DOWN = 2 / 3;

function firstRowOnScreen(list: Element): Element {
  const row = [...list.children].find(
    (item) => item.getBoundingClientRect().top >= 0,
  );
  if (row === undefined) {
    throw new Error("no row is on the screen");
  }
  return row;
}

test("keeps every drawn row in place on each frame while scrolling up through rows not measured yet", async () => {
  const { list, frame } = await renderStackedRows(3000);
  window.scrollTo(0, frame.getBoundingClientRect().height * FAR_DOWN);
  await settled();
  const row = firstRowOnScreen(list.element());
  const tops = [row.getBoundingClientRect().top];

  for (let step = 0; step < FRAMES_SCROLLED; step += 1) {
    window.scrollBy(0, -SCROLL_STEP);
    await nextFrame();
    tops.push(row.getBoundingClientRect().top);
  }

  expect(tops.slice(1).map((top, index) => top - (tops[index] ?? 0))).toEqual(
    Array.from({ length: FRAMES_SCROLLED }, () => SCROLL_STEP),
  );
});

const SIZING_ROWS = 3000;
const ROWS_BEFORE_RESIZING = 200;

const sizedCell = createRawSnippet((sample: () => Sample) => ({
  render: () =>
    `<p style="block-size: calc(3.5em * var(--shown-text-scale)); box-sizing: content-box; padding-block-end: 5%">${sample().name}</p>`,
}));

test.each([
  {
    change: "the list grows narrower",
    resize: (list: HTMLElement | SVGElement) => {
      list.style.inlineSize = "50%";
    },
  },
  {
    change: "its text grows larger",
    resize: (list: HTMLElement | SVGElement) => {
      list.style.fontSize = "20px";
    },
  },
  {
    change: "the text scale grows",
    resize: () => {
      document.documentElement.style.setProperty("--text-scale", "1.5");
      onTestFinished(() => {
        document.documentElement.style.removeProperty("--text-scale");
      });
    },
  },
  {
    change: "the system's font scale grows",
    resize: () => {
      followFontScale(1.5);
      onTestFinished(() => {
        document.documentElement.style.removeProperty(SYSTEM_FONT_SCALE);
      });
    },
  },
])("measures rows afresh once $change", async ({ resize }) => {
  const { list, frame } = await renderStackedRows(SIZING_ROWS, sizedCell);
  window.scrollTo(
    0,
    frame.getBoundingClientRect().top +
      window.scrollY +
      frame.getBoundingClientRect().height *
        (ROWS_BEFORE_RESIZING / SIZING_ROWS),
  );
  await settled();

  resize(list.element());
  await settled();

  const row = list.getByRole("listitem").first().element();
  expect(frame.getBoundingClientRect().height).toBeCloseTo(
    SIZING_ROWS * row.getBoundingClientRect().height,
    0,
  );
});

test("tells its one column once while scrolling through rows of different heights", async () => {
  const told = vi.fn<(columns: number) => void>();
  const { frame } = await renderRows({
    items: samples(3000),
    cell: mixedCell,
    onColumns: told,
  });

  for (let step = 0; step < FRAMES_SCROLLED; step += 1) {
    window.scrollBy(0, SCROLL_STEP);
    await nextFrame();
  }
  await settled();

  expect(frame.getBoundingClientRect().top).toBeLessThan(0);
  expect(told.mock.calls).toEqual([[1]]);
});

test("makes room for every row at its laid out size while drawn scaled down", async () => {
  const { list } = await renderGrid(TEN_THOUSAND, {
    cell: shortCell,
    baseElement: scaledDown(),
  });
  await settled();
  const rowGap = Number.parseFloat(getComputedStyle(list.element()).rowGap);

  const frame = list.element().parentElement;

  expect(frame?.offsetHeight).toBe(
    (TEN_THOUSAND / COLUMNS) * (SHORT_ROW + rowGap),
  );
});

test("makes room for single-column rows at their laid out heights while drawn scaled down", async () => {
  const rows = 9;

  const { frame } = await renderRows({
    items: samples(rows),
    cell: mixedCell,
    baseElement: scaledDown(),
  });

  expect(frame.offsetHeight).toBe(mixedTopOf(rows));
});

test("lays out every row on screen while drawn scaled down and scrolled partway", async () => {
  const { list } = await renderGrid(TEN_THOUSAND, {
    cell: shortCell,
    baseElement: scaledDown(),
  });
  await settled();

  const frame = list.element().parentElement;
  window.scrollTo(0, (frame?.getBoundingClientRect().height ?? 0) / 2);
  await settled();

  const drawn = list.getByRole("listitem").elements();
  expect(drawn.at(0)?.getBoundingClientRect().top).toBeLessThanOrEqual(0);
  expect(drawn.at(-1)?.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
    window.innerHeight,
  );
});

test("keeps the measured heights of its rows and their place once drawn at full size again", async () => {
  const holder = scaledDown();
  const { frame } = await renderRows({
    items: samples(3000),
    cell: mixedCell,
    baseElement: holder,
  });
  for (let step = 0; step < FRAMES_SCROLLED; step += 1) {
    window.scrollBy(0, SCROLL_STEP);
    await nextFrame();
  }
  await settled();
  const scrolledTo = window.scrollY;
  const room = frame.offsetHeight;

  drawnAt(holder, "none");
  window.dispatchEvent(new Event("resize"));
  await settled();

  expect(frame.offsetHeight).toBe(room);
  expect(window.scrollY).toBe(scrolledTo);
});

test("brings a row far down into view when revealed while drawn scaled down in its scroller", async () => {
  const scroller = appendScroller();
  let reveal: Reveal | undefined;
  await renderRuns((ready) => {
    reveal = ready;
  }, scaledDown(scroller));
  const far = 3000;

  const revealed = await reveal?.(far);

  expect(revealed?.textContent).toBe(`Sample ${String(far + 1)}`);
  const view = scroller.getBoundingClientRect();
  const box = revealed?.getBoundingClientRect();
  expect(box?.top).toBeGreaterThanOrEqual(view.top);
  expect(box?.bottom).toBeLessThanOrEqual(view.bottom);
});

test("lays out its rows once drawn at a size again after being drawn at none", async () => {
  const holder = scaledDown();
  drawnAt(holder, "scale(0)");
  await render(
    VirtualGrid<Sample>,
    {
      items: samples(TEN_THOUSAND),
      key: (sample: Sample) => sample.id,
      label: LABEL,
      isComplete: true,
      cell: shortCell,
      class: "grid-cols-4 gap-lg",
    },
    { baseElement: holder },
  );
  await settled();

  drawnAt(holder, "none");
  window.dispatchEvent(new Event("resize"));

  const frame = holder.querySelector(".virtual-rows");
  await expect
    .poll(() => frame?.getBoundingClientRect().height)
    .toBeGreaterThan(window.innerHeight);
});

async function spaceUnderLastRow(
  trailingGap: "kept" | "dropped" | undefined,
  options: { readonly count?: number; readonly cell?: typeof cell } = {},
): Promise<{ readonly under: number; readonly gap: number }> {
  const { list } = await renderGrid(options.count ?? 8, {
    ...(trailingGap === undefined ? {} : { trailingGap }),
    ...(options.cell === undefined ? {} : { cell: options.cell }),
  });
  await scrollToEnd();
  await settled();
  const shown = list.element();
  const frame = shown.parentElement;
  if (frame === null) {
    throw new Error("the grid has no frame");
  }
  return {
    under:
      frame.getBoundingClientRect().bottom -
      shown.getBoundingClientRect().bottom,
    gap: Number.parseFloat(getComputedStyle(shown).rowGap),
  };
}

test("keeps a row gap's room under the last row by default", async () => {
  const { under, gap } = await spaceUnderLastRow(undefined);

  expect(under).toBe(gap);
});

test("ends at the last row when asked to drop the gap under it", async () => {
  const { under } = await spaceUnderLastRow("dropped");

  expect(under).toBe(0);
});

function cellTallAt(tall: number): typeof cell {
  return createRawSnippet((sample: () => Sample) => ({
    render: () =>
      `<p style="block-size: ${String(Number(sample().id) === tall ? TALL_ROW : SHORT_ROW)}px">${sample().name}</p>`,
  }));
}

test.each([
  ["last row", 8, 7],
  ["last row of ten thousand items", TEN_THOUSAND, TEN_THOUSAND - 1],
  ["row above the last", 8, 0],
] as const)(
  "ends a grid at its last row when its %s is taller than the others",
  async (_, count, tall) => {
    const { under } = await spaceUnderLastRow("dropped", {
      count,
      cell: cellTallAt(tall),
    });

    expect(under).toBeCloseTo(0, 1);
  },
);

test("keeps the room of a taller last row once scrolled back to the top", async () => {
  await renderGrid(TEN_THOUSAND, { cell: cellTallAt(TEN_THOUSAND - 1) });
  await scrollToEnd();
  const heightAtEnd = document.documentElement.scrollHeight;

  window.scrollTo(0, 0);
  await settled();

  expect(document.documentElement.scrollHeight).toBe(heightAtEnd);
});

function rowsSizeWhenFirstDrawn(frame: HTMLElement): Promise<string> {
  return new Promise((resolve) => {
    new ResizeObserver((_, observer) => {
      observer.disconnect();
      resolve(frame.style.getPropertyValue("--rows-size"));
    }).observe(frame);
  });
}

test("makes room for its rows before the frame it was put in part-way through is drawn", async () => {
  const holder = document.createElement("div");
  document.body.append(holder);
  let grid: ReturnType<typeof mount> | undefined;
  onTestFinished(() => {
    if (grid !== undefined) {
      void unmount(grid);
    }
    holder.remove();
  });

  const rowsSize = await new Promise<string>((resolve) => {
    requestAnimationFrame(() => {
      grid = mount(VirtualGrid<Sample>, {
        target: holder,
        props: {
          items: samples(TEN_THOUSAND),
          key: (sample: Sample) => sample.id,
          label: LABEL,
          isComplete: true,
          cell,
          class: "grid-cols-4 gap-lg",
        },
      });
      flushSync();
      const frame = holder.querySelector<HTMLElement>(".virtual-rows");
      if (frame !== null) {
        resolve(rowsSizeWhenFirstDrawn(frame));
      }
    });
  });

  expect(rowsSize).not.toBe("");
});

async function renderKeeping(items: readonly Sample[]) {
  let rows: GridRows | undefined;
  const screen = await render(VirtualGrid<Sample>, {
    items,
    key: (sample: Sample) => sample.id,
    label: LABEL,
    isComplete: true,
    cell,
    class: "grid-cols-4 gap-lg",
    onRowsReady: (ready: GridRows) => {
      rows = ready;
    },
  });
  const list = screen.getByRole("list", { name: LABEL });
  await expect.element(list.getByRole("listitem").first()).toBeVisible();
  await settled();
  if (rows === undefined) {
    throw new Error("the grid never said its rows were ready");
  }
  return { screen, list, rows };
}

function topOf(name: string): number | undefined {
  return [...document.querySelectorAll("li")]
    .find((item) => item.textContent === name)
    ?.getBoundingClientRect().top;
}

const KEPT_AT = 120;

test("scrolls a row deep in the list to where it is kept", async () => {
  const { rows } = await renderKeeping(samples(TEN_THOUSAND));

  await rows.keep({ key: "5000", topFor: () => KEPT_AT });

  expect(topOf("Sample 5001")).toBeCloseTo(KEPT_AT, 0);
});

test("keeps the element of a row whose place in the list changes", async () => {
  const all = samples(TEN_THOUSAND);
  const { screen, rows } = await renderKeeping(all);
  await rows.keep({ key: "5000", topFor: () => KEPT_AT });
  const before = [...document.querySelectorAll("li")].find(
    (item) => item.textContent === "Sample 5001",
  );

  const kept = rows.keep({ key: "5000", topFor: () => KEPT_AT });
  await screen.rerender({ items: all.slice(4000) });
  await kept;

  expect(topOf("Sample 5001")).toBeCloseTo(KEPT_AT, 0);
  expect(before?.isConnected).toBe(true);
});

test("keeps a row in place as the grid is laid out in other columns", async () => {
  const { screen, rows } = await renderKeeping(samples(TEN_THOUSAND));
  await rows.keep({ key: "5000", topFor: () => KEPT_AT });

  const kept = rows.keep({ key: "5000", topFor: () => KEPT_AT });
  await screen.rerender({ class: "grid-cols-7 gap-lg" });
  await kept;

  expect(topOf("Sample 5001")).toBeCloseTo(KEPT_AT, 0);
});

test("ends at the row kept last when asked for two at once", async () => {
  const { rows } = await renderKeeping(samples(TEN_THOUSAND));

  await Promise.all([
    rows.keep({ key: "2000", topFor: () => KEPT_AT }),
    rows.keep({ key: "7000", topFor: () => KEPT_AT }),
  ]);

  expect(topOf("Sample 7001")).toBeCloseTo(KEPT_AT, 0);
});

test("waits for the row asked for last before telling anyone it is done", async () => {
  const { rows } = await renderKeeping(samples(TEN_THOUSAND));

  const first = rows.keep({ key: "2000", topFor: () => KEPT_AT });
  void rows.keep({ key: "7000", topFor: () => KEPT_AT });
  await first;

  expect(topOf("Sample 7001")).toBeCloseTo(KEPT_AT, 0);
});

test("tells which items it holds", async () => {
  const { rows } = await renderKeeping(samples(10));

  expect([rows.has("9"), rows.has("10")]).toEqual([true, false]);
});

test("draws the rows scrolled to again after keeping one failed", async () => {
  const { list, rows } = await renderKeeping(samples(TEN_THOUSAND));
  let asked = 0;

  const kept = rows.keep({
    key: "10",
    topFor: (height) => {
      const drawn = document.querySelector("li")?.getBoundingClientRect();
      if (height === drawn?.height) {
        asked += 1;
        throw new Error("nowhere to stand");
      }
      return KEPT_AT;
    },
  });

  await expect(kept).rejects.toThrow("nowhere to stand");
  expect(asked).toBeGreaterThan(0);
  window.scrollTo(0, document.documentElement.scrollHeight / 2);
  await settled();
  await expect
    .element(list.getByText("Sample 5001", { exact: true }))
    .toBeInTheDocument();
});

const COVER_COLUMNS = 4;
const COVER_ROWS = 400;
const ROWS_TALL_FROM = 10;
const MIDDLE_ROW = 200;
const REST_MS = 400;

type RowHeight = (row: number) => number;

/** One row in three has a title of two lines, and past the first few rows two in three do. */
const titledHeight: RowHeight = (row) =>
  row % MIXED_PATTERN === 2 || (row >= ROWS_TALL_FROM && row % 2 === 0)
    ? TALL_ROW
    : SHORT_ROW;

function coverCell(
  columns: number,
  heightOf: RowHeight = titledHeight,
): typeof cell {
  return createRawSnippet((sample: () => Sample) => ({
    render: () => {
      const id = Number(sample().id);
      return `<p data-sample="${String(id)}" style="block-size: calc(${String(heightOf(Math.floor(id / columns)))}px * var(--row-stretch, 1))">${sample().name}</p>`;
    },
  }));
}

interface Covers {
  readonly columns?: number;
  readonly rows?: number;
  readonly heightOf?: RowHeight;
  readonly baseElement?: HTMLElement;
  readonly drawnAs?: string;
  readonly trailingGap?: "kept" | "dropped";
  readonly items?: readonly Sample[];
  readonly total?: number;
  readonly isComplete?: boolean;
  readonly onNearEnd?: () => void;
}

async function renderCovers({
  columns = COVER_COLUMNS,
  rows = COVER_ROWS,
  heightOf = titledHeight,
  ...props
}: Covers = {}) {
  let reveal: Reveal | undefined;
  let kept: GridRows | undefined;
  const { baseElement = document.body, ...rest } = props;
  const screen = await render(
    VirtualGrid<Sample>,
    {
      items: samples(rows * columns),
      key: (sample: Sample) => sample.id,
      label: LABEL,
      isComplete: true,
      cell: coverCell(columns, heightOf),
      class: "gap-lg",
      style: `grid-template-columns: repeat(${String(columns)}, minmax(0, 1fr))`,
      onRevealReady: (ready: Reveal) => {
        reveal = ready;
      },
      onRowsReady: (ready: GridRows) => {
        kept = ready;
      },
      ...rest,
    },
    { baseElement },
  );
  const list = screen.getByRole("list", { name: LABEL });
  await expect.element(list.getByRole("listitem").first()).toBeVisible();
  await settled();
  const shown = list.element();
  const frame = shown.parentElement;
  if (frame === null || reveal === undefined || kept === undefined) {
    throw new Error("the grid was never laid out");
  }
  const gap = Number.parseFloat(getComputedStyle(shown).rowGap);
  return { screen, list, frame, gap, reveal, rows: kept };
}

function topsOnScreen(list: Element): ReadonlyMap<string, number> {
  return new Map(
    [...list.children].flatMap((item) => {
      const { top, bottom } = item.getBoundingClientRect();
      return bottom > 0 && top < window.innerHeight
        ? [[item.textContent, top] as const]
        : [];
    }),
  );
}

function leftOver(
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
  by: number,
): readonly string[] {
  return [...after].flatMap(([name, top]) => {
    const was = before.get(name);
    const moved = was === undefined ? undefined : was - top;
    return moved === undefined || Math.abs(moved - by) < 1
      ? []
      : [`${name} moved ${String(moved)} px for a scroll of ${String(by)}`];
  });
}

/** Scrolls a step a frame, and tells which rows on the screen moved by anything else than was scrolled. */
async function scrollInSteps(
  list: Element,
  step: number,
  steps: number,
): Promise<readonly string[]> {
  const wrong: string[] = [];
  for (let taken = 0; taken < steps; taken += 1) {
    const before = topsOnScreen(list);
    const furthest = document.documentElement.scrollHeight - window.innerHeight;
    const goal = Math.min(Math.max(window.scrollY + step, 0), furthest);
    const by = goal - window.scrollY;
    window.scrollTo(0, goal);
    await nextFrame();
    wrong.push(...leftOver(before, topsOnScreen(list), by));
  }
  return wrong;
}

function drawnRow(frame: Element, row: number, columns = COVER_COLUMNS) {
  return frame.querySelector<HTMLElement>(
    `[data-sample="${String(row * columns)}"]`,
  );
}

async function jumpToRow(frame: HTMLElement, row: number): Promise<void> {
  window.scrollTo(
    0,
    frame.getBoundingClientRect().top +
      window.scrollY +
      (frame.offsetHeight * row) / COVER_ROWS,
  );
  await settled();
}

async function untilRested(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, REST_MS);
  });
  await settled();
}

test.each([
  { columns: 1, step: 30 },
  { columns: 1, step: 300 },
  { columns: 4, step: 30 },
  { columns: 4, step: 300 },
])(
  "moves $columns to a row by just what is scrolled, $step px a frame, through rows of different heights",
  async ({ columns, step }) => {
    const { list, frame } = await renderCovers({ columns });

    const down = await scrollInSteps(list.element(), step, 40);
    await jumpToRow(frame, MIDDLE_ROW);
    const upFromMiddle = await scrollInSteps(list.element(), -step, 40);
    const downAgain = await scrollInSteps(list.element(), step, 60);

    expect({ down, upFromMiddle, downAgain }).toEqual({
      down: [],
      upFromMiddle: [],
      downAgain: [],
    });
  },
);

test("never scrolls the page itself while there is room above for what the rows turn out to need", async () => {
  const { list, frame } = await renderCovers();
  await jumpToRow(frame, MIDDLE_ROW);
  const from = window.scrollY;

  await scrollInSteps(list.element(), -50, 60);
  await untilRested();

  expect(window.scrollY).toBe(from - 50 * 60);
});

test("keeps the same room for rows never drawn however many have been measured", async () => {
  const { list, frame, gap } = await renderCovers();
  const guessed = SHORT_ROW + gap;

  await scrollInSteps(list.element(), 200, 60);

  const measured = Math.floor(
    Number(list.element().lastElementChild?.getAttribute("aria-posinset")) /
      COVER_COLUMNS,
  );
  const known = Array.from(
    { length: measured - 1 },
    (_, row) => titledHeight(row) + gap,
  ).reduce((all, one) => all + one, 0);
  expect(measured).toBeGreaterThan(ROWS_TALL_FROM * 2);
  expect(frame.offsetHeight).toBeCloseTo(
    known + (COVER_ROWS - measured + 1) * guessed,
    0,
  );
});

const tallAboveMiddle: RowHeight = (row) =>
  row >= ROWS_TALL_FROM && row < 60 ? TALL_ROW : SHORT_ROW;
const shortAboveMiddle: RowHeight = (row) =>
  row < ROWS_TALL_FROM || row >= 60 ? TALL_ROW : SHORT_ROW;

test.each([
  { rows: "taller", heightOf: tallAboveMiddle },
  { rows: "shorter", heightOf: shortAboveMiddle },
])(
  "comes to the first row with no gap or cut above it, through rows $rows than expected",
  async ({ heightOf }) => {
    addSpace("before", 60);
    const { list, frame } = await renderCovers({ heightOf });
    await jumpToRow(frame, 60);

    const wrong: string[] = [];
    while (window.scrollY > 0 && wrong.length === 0) {
      wrong.push(...(await scrollInSteps(list.element(), -40, 1)));
    }
    await settled();

    expect(wrong).toEqual([]);
    expect(drawnRow(frame, 0)?.getBoundingClientRect().top).toBe(
      frame.getBoundingClientRect().top,
    );
  },
);

test.each([
  { columns: 1, trailingGap: "kept" },
  { columns: 4, trailingGap: "kept" },
  { columns: 4, trailingGap: "dropped" },
] as const)(
  "leaves what follows in place as its last rows, $columns to each, come into view, the gap under them $trailingGap",
  async ({ columns, trailingGap }) => {
    const after = addSpace("after", 4000);
    const { frame } = await renderCovers({
      columns,
      trailingGap,
      heightOf: (row) => (row > 100 ? TALL_ROW : SHORT_ROW),
    });
    document.body.append(after);
    window.scrollTo(0, frame.offsetTop + frame.offsetHeight + 600);
    await settled();
    const tops = [after.getBoundingClientRect().top];

    for (let step = 0; step < FRAMES_SCROLLED * 2; step += 1) {
      window.scrollBy(0, -SCROLL_STEP);
      await nextFrame();
      tops.push(after.getBoundingClientRect().top);
    }

    expect(tops.slice(1).map((top, index) => top - (tops[index] ?? 0))).toEqual(
      Array.from({ length: FRAMES_SCROLLED * 2 }, () => SCROLL_STEP),
    );
  },
);

test("leaves no gap or cut at the first row after a jump to the top", async () => {
  const { list, frame } = await renderCovers({ heightOf: tallAboveMiddle });
  await jumpToRow(frame, 60);
  await scrollInSteps(list.element(), -40, 40);

  window.scrollTo(0, 0);
  await settled();

  expect(window.scrollY).toBe(0);
  expect(drawnRow(frame, 0)?.getBoundingClientRect().top).toBe(
    frame.getBoundingClientRect().top,
  );
});

async function nearTopWithMoreToFit() {
  const { list, frame } = await renderCovers({ heightOf: tallAboveMiddle });
  await jumpToRow(frame, 60);
  const itemsAbove = () =>
    [...list.element().children].filter(
      (item) => item.getBoundingClientRect().bottom <= 0,
    ).length;
  while (itemsAbove() >= 2 * COVER_COLUMNS) {
    await scrollInSteps(list.element(), -10, 1);
  }
  return { list, frame };
}

test("waits for the finger to lift and the page to rest before it makes room at the top", async () => {
  const { list } = await nearTopWithMoreToFit();
  const scrolledTo = window.scrollY;
  const shown = topsOnScreen(list.element());
  const touched = list.getByRole("listitem").first().element();
  const touch = (type: string) => {
    touched.dispatchEvent(
      new Event(type, { bubbles: true, cancelable: false }),
    );
  };

  touch("touchstart");
  await untilRested();
  const whileHeld = window.scrollY;
  touch("touchend");
  await untilRested();

  expect(whileHeld).toBe(scrolledTo);
  expect(window.scrollY).toBeGreaterThan(scrolledTo);
  expect(leftOver(shown, topsOnScreen(list.element()), 0)).toEqual([]);
});

test.each([5, 80, 300])(
  "brings row %i into view when revealed after rows above turned out taller",
  async (row) => {
    const { list, frame, reveal } = await renderCovers();
    await jumpToRow(frame, MIDDLE_ROW);
    await scrollInSteps(list.element(), -50, 60);

    const revealed = await reveal(row * COVER_COLUMNS);

    const box = revealed?.getBoundingClientRect();
    expect(revealed?.textContent).toBe(
      `Sample ${String(row * COVER_COLUMNS + 1)}`,
    );
    expect(box?.top).toBeGreaterThanOrEqual(0);
    expect(box?.bottom).toBeLessThanOrEqual(window.innerHeight);
  },
);

test.each([5, 80, 300])(
  "keeps row %i where it is asked to stand after rows above turned out taller",
  async (row) => {
    const { list, frame, rows } = await renderCovers();
    await jumpToRow(frame, MIDDLE_ROW);
    await scrollInSteps(list.element(), -50, 60);

    await rows.keep({
      key: String(row * COVER_COLUMNS),
      topFor: () => KEPT_AT,
    });

    expect(drawnRow(frame, row)?.getBoundingClientRect().top).toBeCloseTo(
      KEPT_AT,
      0,
    );
    expect(await scrollInSteps(list.element(), -10, 20)).toEqual([]);
  },
);

function stretchRows(by: number): void {
  document.documentElement.style.setProperty("--row-stretch", String(by));
  onTestFinished(() => {
    document.documentElement.style.removeProperty("--row-stretch");
  });
}

const evenHeight: RowHeight = () => SHORT_ROW;

test.each([
  { cause: "it is told they are drawn another way", drawnAs: "with counts" },
  { cause: "a font arrives, which nothing tells it of", drawnAs: "titles" },
])(
  "forgets the heights of rows drawn earlier once $cause",
  async ({ drawnAs }) => {
    const { screen, list, frame, gap } = await renderCovers({
      heightOf: evenHeight,
      drawnAs: "titles",
    });
    await scrollInSteps(list.element(), 100, 40);
    const shown = topsOnScreen(list.element());
    const [[atTop, top] = ["", Number.NaN]] = [...shown];

    stretchRows(1.5);
    await screen.rerender({ drawnAs });
    await untilRested();

    expect(frame.offsetHeight).toBeCloseTo(
      COVER_ROWS * (SHORT_ROW * 1.5 + gap),
      0,
    );
    expect(topsOnScreen(list.element()).get(atTop)).toBeCloseTo(top, 0);
  },
);

test("keeps the heights it knows when told of a change that leaves its rows as tall", async () => {
  const { screen, list, frame } = await renderCovers();
  await scrollInSteps(list.element(), 200, 40);
  const room = frame.offsetHeight;
  const scrolledTo = window.scrollY;

  await screen.rerender({ drawnAs: "selecting" });
  await untilRested();

  expect(frame.offsetHeight).toBe(room);
  expect(window.scrollY).toBe(scrolledTo);
});

test("keeps the row at the top in place from the first frame with a new item above it", async () => {
  const { screen, list, frame } = await renderCovers();
  await jumpToRow(frame, MIDDLE_ROW);
  const [, , middle] = [...topsOnScreen(list.element())];
  const [name, top] = middle ?? ["", Number.NaN];

  await screen.rerender({
    items: [{ id: "-1", name: "New" }, ...samples(COVER_ROWS * COVER_COLUMNS)],
  });
  const movedBy: number[] = [];
  for (let frames = 0; frames < FRAMES_TO_SETTLE; frames += 1) {
    await nextFrame();
    const now = topsOnScreen(list.element()).get(name) ?? Number.NaN;
    movedBy.push(Math.abs(Math.round(now - top)));
  }

  expect(movedBy).toEqual(Array.from({ length: FRAMES_TO_SETTLE }, () => 0));
});

test("draws rows that arrive while the end of the list is on the screen in place from their first frame", async () => {
  const all = samples(COVER_ROWS * COVER_COLUMNS);
  const { screen, list, frame } = await renderCovers({
    items: all.slice(0, ROWS_TALL_FROM * COVER_COLUMNS),
    total: all.length,
    isComplete: false,
  });
  addSpace("after", window.innerHeight);
  window.scrollTo(
    0,
    window.scrollY +
      frame.getBoundingClientRect().bottom -
      window.innerHeight / 2,
  );
  await settled();
  expect(topsOnScreen(list.element()).size).toBe(0);

  await screen.rerender({ items: all, isComplete: true });
  const drawn: ReadonlyMap<string, number>[] = [];
  for (let frames = 0; frames < FRAMES_TO_SETTLE; frames += 1) {
    await nextFrame();
    drawn.push(topsOnScreen(list.element()));
  }

  const [first = new Map<string, number>(), ...later] = drawn;
  expect(first.size).toBeGreaterThan(0);
  expect(later.flatMap((tops) => leftOver(first, tops, 0))).toEqual([]);
});

test("measures none of its rows on a frame that draws no other ones", async () => {
  const { list } = await renderCovers({ columns: 4 });
  window.scrollTo(0, 500);
  await untilRested();
  const measuring = vi.spyOn(Element.prototype, "getBoundingClientRect");
  onTestFinished(() => {
    measuring.mockRestore();
  });

  window.scrollBy(0, 1);
  await nextFrame();
  await nextFrame();

  const rows = new Set<unknown>(list.element().children);
  expect(measuring.mock.contexts.filter((one) => rows.has(one))).toEqual([]);
});

test("lays out none of its rows, several items to each, while they are far off the screen", async () => {
  const { list } = await renderCovers({ rows: 20 });
  addSpace("after", 9000);
  window.scrollTo(0, 6000);

  await expect
    .poll(() => list.element().childElementCount, { timeout: 2000 })
    .toBe(0);
});

/** Scrolls a step a frame, and tells the least room below the rows on each step before they are drawn again, as on a page that scrolls on by itself. */
async function emptyAsItScrollsOn(
  list: Element,
  step: number,
  steps: number,
): Promise<readonly number[]> {
  const empty: number[] = [];
  for (let taken = 0; taken < steps; taken += 1) {
    window.scrollBy(0, step);
    const { top, bottom } = list.getBoundingClientRect();
    empty.push(Math.max(top, window.innerHeight - bottom, 0));
    await nextFrame();
    await nextFrame();
  }
  return empty;
}

test("has the rows a fast scroll comes to drawn before it gets there, both ways", async () => {
  const { list, frame } = await renderCovers();
  await jumpToRow(frame, MIDDLE_ROW);
  const step = Math.round(window.innerHeight * 0.45);

  const down = await emptyAsItScrollsOn(list.element(), step, 12);
  const up = await emptyAsItScrollsOn(list.element(), -step, 12);

  const none = Array.from({ length: 9 }, () => 0);
  expect({ down: down.slice(3), up: up.slice(3) }).toEqual({
    down: none,
    up: none,
  });
});

test("draws no more than a screen of rows ahead however fast it scrolls", async () => {
  const { list, gap } = await renderCovers();
  const most: number[] = [];

  for (const screens of [0.2, 0.5, 1, 1.9, 5]) {
    for (let taken = 0; taken < 4; taken += 1) {
      window.scrollBy(0, window.innerHeight * screens);
      await nextFrame();
      await nextFrame();
      most.push(list.element().childElementCount / COVER_COLUMNS);
    }
  }

  const onScreen = Math.ceil(window.innerHeight / (SHORT_ROW + gap)) + 1;
  const behind = 2;
  expect(Math.max(...most)).toBeLessThanOrEqual(2 * onScreen + behind);
});

test("draws no more rows ahead in the many lists far off the screen during a fast scroll", async () => {
  const lists = 20;
  const rows = Math.ceil((2 * window.innerHeight) / SHORT_ROW);
  for (let made = 0; made < lists; made += 1) {
    const place = document.createElement("section");
    document.body.append(place);
    onTestFinished(() => {
      place.remove();
    });
    await renderCovers({ columns: 1, rows, baseElement: place });
  }
  const drawnInAll = () =>
    document.querySelectorAll("section li[aria-posinset]").length;
  const atFirst = drawnInAll();
  let most = 0;

  for (let taken = 0; taken < 8; taken += 1) {
    window.scrollBy(0, window.innerHeight * 0.45);
    await nextFrame();
    await nextFrame();
    most = Math.max(most, drawnInAll());
  }

  const screenOfRows = Math.ceil(window.innerHeight / SHORT_ROW) + 1;
  expect(most).toBeLessThanOrEqual(atFirst + 2 * screenOfRows);
});

test("draws only the rows nearest the screen again once a fast scroll has come to rest", async () => {
  const { list, frame } = await renderCovers({ heightOf: () => SHORT_ROW });
  await jumpToRow(frame, MIDDLE_ROW);
  await untilRested();
  const atRest = list.element().childElementCount;
  const step = Math.round(window.innerHeight * 0.45);

  for (let taken = 0; taken < 6; taken += 1) {
    window.scrollBy(0, step);
    await nextFrame();
    await nextFrame();
  }
  const scrolling = list.element().childElementCount;

  expect(scrolling).toBeGreaterThan(atRest + COVER_COLUMNS);
  await expect
    .poll(() => list.element().childElementCount)
    .toBeLessThanOrEqual(atRest + COVER_COLUMNS);
});

/** Scrolls on fast and puts the focus on the last row drawn ahead without scrolling to it, as a list does that gives the focus back. */
async function focusAheadOfAFastScroll(list: Element): Promise<HTMLElement> {
  await emptyAsItScrollsOn(list, Math.round(window.innerHeight * 0.45), 6);
  const ahead = list.lastElementChild;
  if (!(ahead instanceof HTMLElement)) {
    throw new Error("the list drew no rows");
  }
  ahead.tabIndex = -1;
  ahead.focus({ preventScroll: true });
  expect(ahead.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
  return ahead;
}

test("keeps the rows drawn ahead while one of them has the focus, and drops them once it has gone", async () => {
  const { list, frame } = await renderCovers({ heightOf: () => SHORT_ROW });
  await jumpToRow(frame, MIDDLE_ROW);
  await untilRested();
  const atRest = list.element().childElementCount;
  const focused = await focusAheadOfAFastScroll(list.element());

  await untilRested();
  const withFocus = document.activeElement;
  focused.blur();

  expect(withFocus).toBe(focused);
  await expect
    .poll(() => list.element().childElementCount)
    .toBeLessThanOrEqual(atRest + COVER_COLUMNS);
});

test("keeps the rows drawn ahead as the focus moves from one of them to another", async () => {
  const { list, frame } = await renderCovers({ heightOf: () => SHORT_ROW });
  await jumpToRow(frame, MIDDLE_ROW);
  const focused = await focusAheadOfAFastScroll(list.element());
  await untilRested();
  const beside = focused.previousElementSibling as HTMLElement;
  beside.tabIndex = -1;

  beside.focus({ preventScroll: true });
  await untilRested();

  expect(document.activeElement).toBe(beside);
});

test("drops the rows drawn ahead once the one with the focus has come onto the screen", async () => {
  const { list, frame } = await renderCovers({ heightOf: () => SHORT_ROW });
  await jumpToRow(frame, MIDDLE_ROW);
  await untilRested();
  const atRest = list.element().childElementCount;
  const focused = await focusAheadOfAFastScroll(list.element());
  await untilRested();

  while (focused.getBoundingClientRect().bottom > window.innerHeight) {
    window.scrollBy(0, SHORT_ROW / 2);
    await nextFrame();
    await nextFrame();
  }

  await expect
    .poll(() => list.element().childElementCount)
    .toBeLessThanOrEqual(atRest + COVER_COLUMNS);
  expect(document.activeElement).toBe(focused);
});

test("draws no rows ahead while it holds one in place right after a fast scroll", async () => {
  const { list, frame, rows } = await renderCovers({
    heightOf: () => SHORT_ROW,
  });
  await jumpToRow(frame, MIDDLE_ROW);
  const atRest = list.element().childElementCount;
  await emptyAsItScrollsOn(
    list.element(),
    Math.round(window.innerHeight * 0.45),
    6,
  );
  const scrolling = list.element().childElementCount;
  const held: number[] = [];

  await rows.keep({
    key: String((MIDDLE_ROW + 50) * COVER_COLUMNS),
    topFor: () => {
      held.push(list.element().childElementCount);
      return 0;
    },
  });

  expect(scrolling).toBeGreaterThan(atRest + COVER_COLUMNS);
  expect(held.at(-1)).toBeLessThanOrEqual(atRest + COVER_COLUMNS);
});

test("asks for more items while the last to have come are still screens away", async () => {
  const onNearEnd = vi.fn();
  const { gap } = await renderCovers({
    items: samples(COVER_ROWS * COVER_COLUMNS),
    heightOf: () => SHORT_ROW,
    total: 4 * COVER_ROWS * COVER_COLUMNS,
    isComplete: false,
    onNearEnd,
  });
  const lastToHaveCome = COVER_ROWS * (SHORT_ROW + gap);
  expect(onNearEnd).not.toHaveBeenCalled();

  window.scrollTo(0, lastToHaveCome - 4 * window.innerHeight);

  await expect.poll(() => onNearEnd.mock.calls.length).toBeGreaterThan(0);
});

test("asks for nothing more, though its items end within a few screens, until it is scrolled", async () => {
  const onNearEnd = vi.fn();
  const { gap } = await renderCovers({
    items: samples(
      COVER_COLUMNS * Math.ceil((3 * window.innerHeight) / SHORT_ROW),
    ),
    heightOf: () => SHORT_ROW,
    total: COVER_ROWS * COVER_COLUMNS,
    isComplete: false,
    onNearEnd,
  });
  await untilRested();
  const beforeScrolling = onNearEnd.mock.calls.length;

  window.scrollTo(0, gap);

  await expect.poll(() => onNearEnd.mock.calls.length).toBeGreaterThan(0);
  expect(beforeScrolling).toBe(0);
});

test("keeps the last rows of a list of single rows laid out while it is far above the screen", async () => {
  const { list } = await renderCovers({ columns: 1, rows: 20 });
  addSpace("after", 9000);
  window.scrollTo(0, 6000);

  await expect
    .element(list.getByText("Sample 20", { exact: true }))
    .toBeInTheDocument();
});

test("lays out the first rows of a list of single rows while it is far below the screen", async () => {
  addSpace("before", 6000);

  const { list } = await renderCovers({ columns: 1, rows: 20 });

  await expect
    .element(list.getByText("Sample 1", { exact: true }))
    .toBeInTheDocument();
});

test.each([
  { from: "its start", scrolledBy: 0 },
  { from: "further down", scrolledBy: 5_000 },
])(
  "goes quietly when its page drops what it lists as its items change, seen from $from",
  async ({ scrolledBy }) => {
    const owner = { items: samples(TEN_THOUSAND) };
    const screen = await render(DroppedGridHarness, { owner, hides: 0, cell });
    await expect
      .element(screen.getByRole("list", { name: LABEL }))
      .toBeVisible();
    window.scrollTo(0, scrolledBy);
    await settled();

    await screen.rerender({ owner: undefined, hides: COLUMNS });

    await expect.element(screen.getByText("Gone")).toBeVisible();
    await expect
      .element(screen.getByRole("list", { name: LABEL }))
      .not.toBeInTheDocument();
  },
);

test("draws only as many items at first as it is told to, and all the screen holds before they are seen", async () => {
  const target = document.createElement("div");
  document.body.append(target);
  const grid = mount(VirtualGrid<Sample>, {
    target,
    props: {
      items: samples(TEN_THOUSAND),
      key: (sample: Sample) => sample.id,
      label: LABEL,
      isComplete: true,
      cell,
      class: "grid-cols-4 gap-lg",
      itemsBeforeMeasuring: COLUMNS,
    },
  });
  onTestFinished(async () => {
    await unmount(grid);
    target.remove();
  });
  flushSync();
  const drawnAtFirst = target.querySelectorAll("li").length;

  await settled();

  const bottoms = [...target.querySelectorAll("li")].map(
    (item) => item.getBoundingClientRect().bottom,
  );
  expect(drawnAtFirst).toBe(COLUMNS);
  expect(Math.max(...bottoms)).toBeGreaterThanOrEqual(window.innerHeight);
});
