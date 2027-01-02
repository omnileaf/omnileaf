import { createRawSnippet } from "svelte";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { drawnAt, scaledDown } from "./scaled-down";
import VirtualTable from "./VirtualTable.svelte";

interface Sample {
  readonly id: string;
  readonly name: string;
}

const TEN_THOUSAND = 10_000;
const LABEL = "Samples";
const ROW_HEIGHT = 40;

const head = createRawSnippet(() => ({
  render: () => `<thead><tr aria-rowindex="1"><th>Name</th></tr></thead>`,
}));

const row = createRawSnippet(
  (sample: () => Sample, rowIndex: () => number) => ({
    render: () =>
      `<tr aria-rowindex="${String(rowIndex())}"><td class="block-row">${sample().name}</td></tr>`,
  }),
);

function samples(count: number): Sample[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index),
    name: `Sample ${String(index + 1)}`,
  }));
}

afterEach(() => {
  window.scrollTo(0, 0);
});

const fixedRow = createRawSnippet(
  (sample: () => Sample, rowIndex: () => number) => ({
    render: () =>
      `<tr aria-rowindex="${String(rowIndex())}" style="block-size: ${String(ROW_HEIGHT)}px"><td>${sample().name}</td></tr>`,
  }),
);

async function renderTable(
  count: number,
  options: {
    isComplete?: boolean;
    onNearEnd?: () => void;
    row?: typeof row;
    rowsTogether?: number;
    baseElement?: HTMLElement;
  } = {},
) {
  await render(
    VirtualTable<Sample>,
    {
      items: samples(count),
      key: (sample: Sample) => sample.id,
      label: LABEL,
      columns: 1,
      isComplete: options.isComplete ?? true,
      ...(options.onNearEnd === undefined
        ? {}
        : { onNearEnd: options.onNearEnd }),
      ...(options.rowsTogether === undefined
        ? {}
        : { rowsTogether: options.rowsTogether }),
      head,
      row: options.row ?? row,
    },
    { baseElement: options.baseElement ?? document.body },
  );
  const table = document.querySelector<HTMLTableElement>(
    `table[aria-label="${LABEL}"]`,
  );
  if (table === null) {
    throw new Error("the table isn't on the page");
  }
  await expect.poll(() => bodyRows(table).length).toBeGreaterThan(0);
  return table;
}

function bodyRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return [...table.querySelectorAll<HTMLTableRowElement>("tbody tr")].filter(
    (tableRow) => tableRow.getAttribute("aria-hidden") !== "true",
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

test("lays out only the rows near the screen out of ten thousand items", async () => {
  const table = await renderTable(TEN_THOUSAND);
  await nextFrame();

  const laidOut = bodyRows(table).length;

  expect(laidOut).toBeLessThan(TEN_THOUSAND / 50);
});

test("makes room for every row, so the page scrolls as far as the last", async () => {
  const table = await renderTable(TEN_THOUSAND);
  await nextFrame();
  const rowHeight = bodyRows(table)[0]?.getBoundingClientRect().height ?? 0;

  const pageHeight = document.documentElement.scrollHeight;

  expect(pageHeight).toBeGreaterThan(TEN_THOUSAND * rowHeight);
});

test("lays out the rows scrolled to", async () => {
  const table = await renderTable(TEN_THOUSAND);
  await nextFrame();

  window.scrollTo(0, document.documentElement.scrollHeight / 2);
  await nextFrame();
  await nextFrame();

  const names = bodyRows(table).map((tableRow) => tableRow.textContent);
  expect(names).toContain("Sample 5001");
  expect(names).not.toContain("Sample 1");
});

const ruledRow = createRawSnippet(
  (sample: () => Sample, rowIndex: () => number) => ({
    render: () =>
      `<tr aria-rowindex="${String(rowIndex())}" style="block-size: ${String(ROW_HEIGHT)}px; border-block-end: 1px solid"><td>${sample().name}</td></tr>`,
  }),
);

/** A ruled table that starts halfway down a pixel has its rows drawn a pixel lower or higher as others come and go. */
function halfwayDownAPixel(): HTMLElement {
  const place = document.createElement("div");
  place.style.paddingBlockStart = "300.5px";
  document.body.append(place);
  onTestFinished(() => {
    place.remove();
  });
  return place;
}

test("leaves the page where it's scrolled up to as rows come and go", async () => {
  await renderTable(TEN_THOUSAND, {
    row: ruledRow,
    baseElement: halfwayDownAPixel(),
  });
  await nextFrame();
  window.scrollTo(0, 100 * ROW_HEIGHT);
  await nextFrame();
  await nextFrame();
  const moves: number[] = [];

  for (let scrolled = 0; scrolled < 24; scrolled += 1) {
    window.scrollBy(0, -2 * ROW_HEIGHT - 7);
    const scrolledTo = window.scrollY;
    await nextFrame();
    await nextFrame();
    moves.push(window.scrollY - scrolledTo);
  }

  expect(moves).toEqual(moves.map(() => 0));
});

test("swaps its rows a group at a time while scrolled a row at a time", async () => {
  const ROWS_SCROLLED = 12;
  const table = await renderTable(TEN_THOUSAND, {
    row: fixedRow,
    rowsTogether: 3,
  });
  await nextFrame();
  const starts: string[] = [];

  for (let scrolled = 0; scrolled <= ROWS_SCROLLED; scrolled += 1) {
    window.scrollTo(0, (100 + scrolled) * ROW_HEIGHT);
    await nextFrame();
    await nextFrame();
    starts.push(bodyRows(table)[0]?.textContent ?? "");
  }

  expect(new Set(starts).size - 1).toBe(ROWS_SCROLLED / 3);
});

test("gives each row its place in the whole table, counting the heading row", async () => {
  const table = await renderTable(TEN_THOUSAND);

  const first = bodyRows(table)[0];

  expect(first?.getAttribute("aria-rowindex")).toBe("2");
  expect(table.getAttribute("aria-rowcount")).toBe(String(TEN_THOUSAND + 1));
});

test("leaves the number of rows unknown while more items may come", async () => {
  const table = await renderTable(8, { isComplete: false });

  expect(table.getAttribute("aria-rowcount")).toBe("-1");
});

test("asks for more items once the screen nears the last row", async () => {
  const onNearEnd = vi.fn();

  await renderTable(8, { isComplete: false, onNearEnd });

  await expect.poll(() => onNearEnd.mock.calls.length).toBeGreaterThan(0);
});

test("asks for nothing more far from the last row", async () => {
  const onNearEnd = vi.fn();

  await renderTable(TEN_THOUSAND, { isComplete: false, onNearEnd });
  await nextFrame();

  expect(onNearEnd).not.toHaveBeenCalled();
});

test("makes room for every row at its laid out height while drawn scaled down", async () => {
  const table = await renderTable(TEN_THOUSAND, {
    row: fixedRow,
    baseElement: scaledDown(),
  });
  await nextFrame();

  const body = table.tBodies.item(0);

  expect(body?.offsetHeight).toBe(TEN_THOUSAND * ROW_HEIGHT);
});

test("lays out every row on screen while drawn scaled down and scrolled partway", async () => {
  const table = await renderTable(TEN_THOUSAND, {
    row: fixedRow,
    baseElement: scaledDown(),
  });
  await nextFrame();

  window.scrollTo(0, table.getBoundingClientRect().height / 2);
  await nextFrame();
  await nextFrame();

  const drawn = bodyRows(table);
  expect(drawn.at(0)?.getBoundingClientRect().top).toBeLessThanOrEqual(0);
  expect(drawn.at(-1)?.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(
    window.innerHeight,
  );
});

test("lays out its rows once drawn at a size again after being drawn at none", async () => {
  const holder = scaledDown();
  drawnAt(holder, "scale(0)");
  const table = await renderTable(TEN_THOUSAND, {
    row: fixedRow,
    baseElement: holder,
  });
  await nextFrame();

  drawnAt(holder, "none");
  window.dispatchEvent(new Event("resize"));

  await expect
    .poll(() => table.tBodies.item(0)?.offsetHeight)
    .toBe(TEN_THOUSAND * ROW_HEIGHT);
});

const pressableRow = createRawSnippet(
  (sample: () => Sample, rowIndex: () => number) => ({
    render: () =>
      `<tr aria-rowindex="${String(rowIndex())}" style="block-size: ${String(ROW_HEIGHT)}px"><td><button>${sample().name}</button></td></tr>`,
  }),
);

function buttonIn(drawnRow: HTMLTableRowElement | undefined): HTMLElement {
  const button = drawnRow?.querySelector("button");
  if (button === null || button === undefined) {
    throw new Error("the row has no button");
  }
  return button;
}

async function scrolledTo(top: number): Promise<void> {
  window.scrollTo(0, top);
  await nextFrame();
  await nextFrame();
}

function placesOff(table: HTMLTableElement): string[] {
  const top = table.tBodies.item(0)?.getBoundingClientRect().top ?? 0;
  return bodyRows(table)
    .filter(
      (drawn) =>
        Math.round(drawn.getBoundingClientRect().top - top) !==
        (Number(drawn.ariaRowIndex) - 2) * ROW_HEIGHT,
    )
    .map(({ textContent }) => textContent);
}

for (const { way, far } of [
  { way: "down", far: 5000 },
  { way: "up", far: 0 },
]) {
  test(`keeps the focused row, and the focus on it, while the page scrolls far ${way}`, async () => {
    const table = await renderTable(TEN_THOUSAND, { row: pressableRow });
    await nextFrame();
    await scrolledTo(1000 * ROW_HEIGHT);
    const focused = buttonIn(bodyRows(table)[10]);
    focused.focus();

    await scrolledTo(far * ROW_HEIGHT);

    expect(document.activeElement).toBe(focused);
    expect(bodyRows(table).map(({ ariaRowIndex }) => ariaRowIndex)).toContain(
      String(far + 2),
    );
    expect(bodyRows(table).length).toBeLessThan(60);
    expect(placesOff(table)).toEqual([]);
    expect(table.tBodies.item(0)?.offsetHeight).toBe(TEN_THOUSAND * ROW_HEIGHT);
  });
}

test("lets a row scrolled away go once the focus leaves it", async () => {
  const table = await renderTable(TEN_THOUSAND, { row: pressableRow });
  await nextFrame();
  const focused = buttonIn(bodyRows(table)[3]);
  focused.focus();
  await scrolledTo(5000 * ROW_HEIGHT);
  expect(focused.isConnected).toBe(true);

  focused.blur();

  await expect.poll(() => focused.isConnected).toBe(false);
});

test("draws the rows beside the focused one without waiting for a frame", async () => {
  const table = await renderTable(TEN_THOUSAND, { row: pressableRow });
  await nextFrame();
  await scrolledTo(1000 * ROW_HEIGHT);
  const first = bodyRows(table)[0];
  const place = Number(first?.ariaRowIndex);

  buttonIn(first).focus({ preventScroll: true });
  await Promise.resolve();

  expect(
    bodyRows(table)
      .slice(0, 3)
      .map(({ ariaRowIndex }) => ariaRowIndex),
  ).toEqual([place - 2, place - 1, place].map(String));
});

function placeOf(table: HTMLTableElement, drawn: HTMLElement): number {
  const top = table.tBodies.item(0)?.getBoundingClientRect().top ?? 0;
  return Math.round((drawn.getBoundingClientRect().top - top) / ROW_HEIGHT) + 1;
}

/** The runs of rows standing one under the other, by their places in the table. */
function runsDrawn(table: HTMLTableElement): number[][] {
  const runs: number[][] = [];
  for (const drawn of bodyRows(table)) {
    const place = placeOf(table, drawn);
    const last = runs.at(-1);
    if (last?.at(-1) === place - 1) {
      last.push(place);
    } else {
      runs.push([place]);
    }
  }
  return runs;
}

function namesAt(table: HTMLTableElement): string[] {
  return bodyRows(table).map(
    (drawn) => `${String(placeOf(table, drawn))} ${drawn.textContent}`,
  );
}

function namesDue(table: HTMLTableElement, items: readonly Sample[]): string[] {
  return runsDrawn(table)
    .flat()
    .map((place) => `${String(place)} ${items[place - 1]?.name ?? "no row"}`);
}

function focusedName(): string | undefined {
  return document.activeElement?.closest("td")?.textContent;
}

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

async function changeableTable(items: readonly Sample[], orderedBy: string) {
  const given = {
    key: (sample: Sample) => sample.id,
    label: LABEL,
    columns: 1,
    isComplete: true,
    head,
    row: pressableRow,
  };
  const screen = await render(VirtualTable<Sample>, {
    ...given,
    items,
    orderedBy,
  });
  const table = screen.getByRole("table").element() as HTMLTableElement;
  await nextFrame();
  await nextFrame();
  return {
    table,
    change: async (now: readonly Sample[], order = orderedBy) => {
      await screen.rerender({ ...given, items: now, orderedBy: order });
      await nextFrame();
      await nextFrame();
    },
  };
}

for (const { way, keys, next } of [
  { way: "after", keys: "{Tab}", next: 1012 },
  { way: "before", keys: "{Shift>}{Tab}{/Shift}", next: 1010 },
]) {
  test(`goes with the keyboard to the row ${way} the focused one from far away, and back to where it stands`, async () => {
    const table = await renderTable(TEN_THOUSAND, { row: pressableRow });
    await nextFrame();
    await scrolledTo(1000 * ROW_HEIGHT);
    buttonIn(
      bodyRows(table).find(({ textContent }) => textContent === "Sample 1011"),
    ).focus();
    await scrolledTo(5000 * ROW_HEIGHT);

    await userEvent.keyboard(keys);
    await nextFrame();
    await nextFrame();

    expect(focusedName()).toBe(`Sample ${String(next)}`);
    const { top = -1, bottom = Infinity } =
      document.activeElement?.getBoundingClientRect() ?? {};
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(placesOff(table)).toEqual([]);
    expect(runsDrawn(table)).toHaveLength(1);
  });
}

test("keeps one group of rows at a time, around the row focused last", async () => {
  const table = await renderTable(TEN_THOUSAND, { row: pressableRow });
  await nextFrame();
  await scrolledTo(1000 * ROW_HEIGHT);
  buttonIn(bodyRows(table)[10]).focus();
  await scrolledTo(5000 * ROW_HEIGHT);
  const second = bodyRows(table).at(-5);
  const place = Number(second?.ariaRowIndex) - 1;

  buttonIn(second).focus({ preventScroll: true });
  await scrolledTo(9000 * ROW_HEIGHT);

  const runs = runsDrawn(table);
  expect(runs).toHaveLength(2);
  expect(runs[0]).toEqual([-2, -1, 0, 1, 2].map((away) => place + away));
});

for (const { where, isTold } of [
  { where: "in view", isTold: true },
  { where: "scrolled away", isTold: true },
  { where: "scrolled away", isTold: false },
]) {
  test(`keeps nothing of a focused row ${where} once its item leaves the list, nor once it is back, ${isTold ? "told" : "not told"} that the focus went`, async () => {
    if (!isTold) {
      holdBackFocusOut();
    }
    const items = samples(1000);
    const { table, change } = await changeableTable(items, "up");
    await scrolledTo(300 * ROW_HEIGHT);
    const focused = bodyRows(table)[10];
    const name = focused?.textContent;
    buttonIn(focused).focus();
    if (where === "scrolled away") {
      await scrolledTo(800 * ROW_HEIGHT);
      expect(runsDrawn(table)).toHaveLength(2);
    }

    const left = items.filter((item) => item.name !== name);
    await change(left);

    expect(document.activeElement).toBe(document.body);
    expect(runsDrawn(table)).toHaveLength(1);
    expect(namesAt(table)).toEqual(namesDue(table, left));
    expect(table.tBodies.item(0)?.offsetHeight).toBe(999 * ROW_HEIGHT);

    await change(items);
    await scrolledTo(900 * ROW_HEIGHT);

    expect(runsDrawn(table)).toHaveLength(1);
  });
}

test("keeps the focused row with its new neighbours once the list is sorted the other way", async () => {
  const items = samples(1000);
  const { table, change } = await changeableTable(items, "up");
  await scrolledTo(300 * ROW_HEIGHT);
  const focused = bodyRows(table).find(
    ({ textContent }) => textContent === "Sample 311",
  );
  buttonIn(focused).focus();
  await scrolledTo(500 * ROW_HEIGHT);

  const sorted = items.toReversed();
  await change(sorted, "down");
  for (const motion of table.getAnimations({ subtree: true })) {
    motion.finish();
  }

  expect(focusedName()).toBe("Sample 311");
  expect(namesAt(table)).toEqual(namesDue(table, sorted));
  const run = runsDrawn(table).find((places) => places.includes(690));
  expect(run).toEqual([688, 689, 690, 691, 692]);
});
