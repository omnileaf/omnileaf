import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { ACT_PAST_OPEN_PX } from "#lib/series/row-swipe.svelte.ts";
import { pageListeners } from "../../../tests/components/page-listeners";
import { swipeAcross } from "../../../tests/components/row-swipe-finger";

import SwipeToRemoveHarness from "./SwipeToRemoveHarness.svelte";

const PHONE_ROW_PX = 358;
const ROW_REMOVE_FILLS_OVER_HALF_OF_PX = 150;
const SHORT_SWIPE_PX = 90;
const FULL_SWIPE_PX = 300;
const NUDGE_PX = ACT_PAST_OPEN_PX - 18;
const FIRST = 7;
const SECOND = 8;
const ROWS = ["Row 1", "Row 2", "Row 3"] as const;

interface Shown {
  readonly swiped: (row: string) => HTMLElement;
  readonly removed: readonly string[];
  readonly presses: readonly string[];
  readonly showOnly: (rows: readonly string[]) => Promise<void>;
  readonly leave: () => Promise<void>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

async function renderRows({
  dir = "ltr",
  widthPx = PHONE_ROW_PX,
}: {
  readonly dir?: "ltr" | "rtl";
  readonly widthPx?: number;
} = {}): Promise<Shown> {
  const removed: string[] = [];
  const presses: string[] = [];
  const { rerender, unmount } = await render(SwipeToRemoveHarness, {
    rows: ROWS,
    onRemove: (row: string) => {
      removed.push(row);
    },
    onPress: (press: string) => {
      presses.push(press);
    },
    dir,
    widthPx,
  });
  return {
    swiped: (row) => {
      const swiped = page
        .getByText(row, { exact: true })
        .element()
        .closest("[data-swiped]");
      if (!(swiped instanceof HTMLElement)) {
        throw new Error(`${row} is not drawn`);
      }
      return swiped;
    },
    removed,
    presses,
    showOnly: (rows) => rerender({ rows }),
    leave: unmount,
  };
}

function buttonNamed(name: string): HTMLElement {
  const button = page.getByRole("button", { name }).element();
  if (!(button instanceof HTMLElement)) {
    throw new Error(`no button ${name}`);
  }
  return button;
}

interface Spot {
  readonly id: number;
  readonly across: number;
  readonly down?: number;
}

function touch(
  target: Element,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  { id, across, down = 0 }: Spot,
): void {
  const box = target.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      pointerId: id,
      isPrimary: id === FIRST,
      bubbles: true,
      cancelable: true,
      clientX: box.x + box.width / 2 + across,
      clientY: box.y + box.height / 2 + down,
    }),
  );
}

function offsetOf(row: HTMLElement): number {
  flushSync();
  return Number.parseFloat(row.style.translate);
}

test("removes nothing on a tap with two fingers", async () => {
  const { swiped, removed } = await renderRows();
  const row = swiped("Row 1");

  touch(row, "pointerdown", { id: FIRST, across: -115 });
  touch(row, "pointerdown", { id: SECOND, across: 115 });
  touch(row, "pointermove", { id: FIRST, across: -114, down: 1 });
  touch(row, "pointerup", { id: FIRST, across: -114, down: 1 });
  touch(row, "pointerup", { id: SECOND, across: 115 });

  expect(removed).toEqual([]);
  expect(offsetOf(row)).toBe(0);
});

for (const place of ["the same row", "another row", "outside the rows"]) {
  test(`removes nothing when a second finger lands on ${place} before the first one swipes`, async () => {
    const { swiped, removed } = await renderRows();
    const row = swiped("Row 1");
    const landed = {
      "the same row": row,
      "another row": swiped("Row 3"),
      "outside the rows": document.body,
    }[place];

    touch(row, "pointerdown", { id: FIRST, across: 150 });
    touch(landed ?? row, "pointerdown", { id: SECOND, across: 0 });
    touch(row, "pointermove", { id: FIRST, across: -150 });
    const whileHeld = offsetOf(row);
    touch(row, "pointerup", { id: FIRST, across: -150 });

    expect(removed).toEqual([]);
    expect([whileHeld, offsetOf(row)]).toEqual([0, 0]);
  });
}

test("opens a row instead of removing it when the finger ends farther down than across", async () => {
  const { swiped, removed } = await renderRows();
  const row = swiped("Row 1");

  touch(row, "pointerdown", { id: FIRST, across: 115 });
  touch(row, "pointermove", { id: FIRST, across: 103 });
  touch(row, "pointermove", { id: FIRST, across: -115, down: 400 });
  touch(row, "pointerup", { id: FIRST, across: -115, down: 400 });

  expect(removed).toEqual([]);
  expect(offsetOf(row)).toBeLessThan(0);
  await expect
    .element(page.getByRole("button", { name: "Remove Row 1" }))
    .toBeVisible();
});

test("removes nothing on a short swipe while another finger rests on another row", async () => {
  const { swiped, removed } = await renderRows();
  const row = swiped("Row 1");
  const other = swiped("Row 3");

  touch(row, "pointerdown", { id: FIRST, across: 20 });
  touch(row, "pointermove", { id: FIRST, across: -10 });
  touch(other, "pointerdown", { id: SECOND, across: 170 });
  touch(row, "pointermove", { id: FIRST, across: -12 });
  touch(other, "pointerup", { id: SECOND, across: 170 });
  const whileHeld = offsetOf(row);
  touch(row, "pointerup", { id: FIRST, across: -12 });

  expect(removed).toEqual([]);
  expect([whileHeld, offsetOf(row), offsetOf(other)]).toEqual([-32, 0, 0]);
});

test("goes on with a swipe when another finger's touch is taken away", async () => {
  const { swiped, removed } = await renderRows();
  const row = swiped("Row 1");
  const other = swiped("Row 3");

  touch(row, "pointerdown", { id: FIRST, across: 150 });
  touch(row, "pointermove", { id: FIRST, across: 0 });
  touch(other, "pointerdown", { id: SECOND, across: 0 });
  touch(other, "pointercancel", { id: SECOND, across: 0 });
  touch(row, "pointermove", { id: FIRST, across: -150 });
  touch(row, "pointerup", { id: FIRST, across: -150 });

  expect(removed).toEqual(["Row 1"]);
});

test("lets go of a swipe whose row goes away under the finger", async () => {
  const { swiped, removed, showOnly } = await renderRows();
  const row = swiped("Row 1");
  touch(row, "pointerdown", { id: FIRST, across: 150 });
  touch(row, "pointermove", { id: FIRST, across: -150 });

  await showOnly(["Row 2", "Row 3"]);
  await showOnly(ROWS);
  const back = swiped("Row 1");
  const whenBack = offsetOf(back);
  touch(back, "pointerup", { id: FIRST, across: -150 });

  expect(whenBack).toBe(0);
  expect(removed).toEqual([]);
});

test("goes on with a swipe while the list is read again", async () => {
  const { swiped, removed, showOnly } = await renderRows();
  const row = swiped("Row 1");
  touch(row, "pointerdown", { id: FIRST, across: 150 });
  touch(row, "pointermove", { id: FIRST, across: -150 });

  await showOnly(["Row 0", ...ROWS]);
  touch(row, "pointerup", { id: FIRST, across: -150 });

  expect(removed).toEqual(["Row 1"]);
});

test("removes nothing when the finger lifts on another row than the one it swiped", async () => {
  const { swiped, removed, showOnly } = await renderRows();
  const row = swiped("Row 1");
  touch(row, "pointerdown", { id: FIRST, across: 150 });
  touch(row, "pointermove", { id: FIRST, across: -150 });

  await showOnly(ROWS.toReversed());
  touch(swiped("Row 2"), "pointerup", { id: FIRST, across: -150 });

  expect(removed).toEqual([]);
  expect(offsetOf(row)).toBe(0);
});

for (const ending of ["pointerup", "pointercancel"] as const) {
  test(`puts a swiped row back and removes nothing on a ${ending} outside the rows`, async () => {
    const { swiped, removed } = await renderRows();
    const row = swiped("Row 1");
    touch(row, "pointerdown", { id: FIRST, across: 150 });
    touch(row, "pointermove", { id: FIRST, across: -150 });

    touch(document.body, ending, { id: FIRST, across: 0 });

    expect(removed).toEqual([]);
    expect(offsetOf(row)).toBe(0);
  });
}

test("listens to the page no longer once it is left with a finger on a row", async () => {
  const { swiped, leave } = await renderRows();
  const row = swiped("Row 1");
  const listeners = pageListeners();
  touch(row, "pointerdown", { id: FIRST, across: 150 });
  touch(row, "pointermove", { id: FIRST, across: -150 });
  const held = listeners.left().length;

  await leave();

  expect(held).toBeGreaterThan(0);
  expect(listeners.left()).toEqual([]);
});

for (const { dir, toward } of [
  { dir: "ltr", toward: -1 },
  { dir: "rtl", toward: 1 },
] as const) {
  test(`keeps a swipe that starts on a button in the row from pressing it in ${dir} text`, async () => {
    const { swiped, removed, presses } = await renderRows({ dir });
    const more = buttonNamed("More for Row 1");

    swipeAcross(more, toward * SHORT_SWIPE_PX);

    expect({ removed, presses }).toEqual({ removed: [], presses: [] });
    expect(Math.sign(offsetOf(swiped("Row 1")))).toBe(toward);
  });

  test(`removes a row swiped all the way toward its start in ${dir} text`, async () => {
    const { swiped, removed } = await renderRows({ dir });

    swipeAcross(swiped("Row 2"), toward * FULL_SWIPE_PX);

    expect(removed).toEqual(["Row 2"]);
  });

  test(`removes nothing on a swipe toward the end in ${dir} text`, async () => {
    const { swiped, removed } = await renderRows({ dir });

    swipeAcross(swiped("Row 2"), -toward * FULL_SWIPE_PX);

    expect(removed).toEqual([]);
  });

  test(`keeps an open row open on a nudge when Remove fills over half of it in ${dir} text`, async () => {
    const { swiped, removed } = await renderRows({
      dir,
      widthPx: ROW_REMOVE_FILLS_OVER_HALF_OF_PX,
    });
    const row = swiped("Row 1");
    swipeAcross(row, toward * SHORT_SWIPE_PX);
    const open = offsetOf(row);

    swipeAcross(row, toward * NUDGE_PX);

    expect(removed).toEqual([]);
    expect(offsetOf(row)).toBe(open);
    expect(Math.abs(open)).toBeGreaterThan(
      ROW_REMOVE_FILLS_OVER_HALF_OF_PX / 2,
    );
  });
}

test("presses a button in the row on a plain tap", async () => {
  const { presses } = await renderRows();
  const more = buttonNamed("More for Row 1");

  touch(more, "pointerdown", { id: FIRST, across: 0 });
  touch(more, "pointerup", { id: FIRST, across: 0 });
  more.click();

  expect(presses).toEqual(["let go on Row 1", "clicked Row 1"]);
});

test("removes nothing on a drag nearly as far down as across", async () => {
  const { swiped, removed } = await renderRows();
  const row = swiped("Row 1");

  touch(row, "pointerdown", { id: FIRST, across: 115 });
  for (const share of [0.25, 0.5, 0.75, 1]) {
    touch(row, "pointermove", {
      id: FIRST,
      across: 115 - 230 * share,
      down: -215 * share,
    });
  }
  touch(row, "pointerup", { id: FIRST, across: -115, down: -215 });

  expect(removed).toEqual([]);
  expect(offsetOf(row)).toBe(0);
});
