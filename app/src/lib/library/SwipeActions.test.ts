import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { ACT_PAST_OPEN_PX } from "#lib/series/row-swipe.svelte.ts";
import {
  easingToken,
  forgetMotionStates,
  holdStill,
  OTHER_THAN_ANDROID_PHONES,
  PHONE,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  transitionsOn,
} from "../../../tests/components/motion-states";
import { pageListeners } from "../../../tests/components/page-listeners";
import {
  swipeAcross,
  touchedAt,
} from "../../../tests/components/row-swipe-finger";
import type { SwipeSide } from "#lib/series/swipe.ts";

import type { SwipeAction } from "./SwipeActions.svelte";
import SwipeActionsHarness from "./SwipeActionsHarness.svelte";

const SHORT_SWIPE = 0.25;
const FULL_SWIPE = 0.75;
const JUST_PAST_ACTIONS_PX = 10;
const PAST_MARGIN_PX = ACT_PAST_OPEN_PX + 2;
const NUDGE_PX = ACT_PAST_OPEN_PX - 18;

interface Row {
  readonly row: HTMLElement;
  readonly showOnly: (rows: readonly string[]) => Promise<void>;
  readonly leave: () => Promise<void>;
  readonly widthPx: number;
  readonly actionsPx: number;
  readonly ran: readonly string[];
}

interface RowOptions {
  readonly rows?: readonly string[];
  readonly dir?: "ltr" | "rtl";
  readonly canSwipe?: (side: SwipeSide) => boolean;
}

async function renderRow({
  rows = ["Seinen"],
  dir = "ltr",
  canSwipe = (side) => side === "towardStart",
}: RowOptions = {}): Promise<Row> {
  const ran: string[] = [];
  const action = (name: string): SwipeAction => ({
    name,
    label: `${name} Seinen`,
    words: name,
    isDestructive: name === "delete",
    act: () => {
      ran.push(name);
    },
  });
  const { container, rerender, unmount } = await render(SwipeActionsHarness, {
    rows,
    actions: [action("rename"), action("delete")],
    onFullSwipe: () => {
      ran.push("full swipe");
    },
    canSwipe,
    dir,
  });
  const row = container.querySelector("[data-swiped]");
  const strip = row?.nextElementSibling;
  if (!(row instanceof HTMLElement) || !(strip instanceof HTMLElement)) {
    throw new Error("the row has no swiped layer or no actions");
  }
  return {
    row,
    showOnly: async (left) => {
      await rerender({ rows: left });
    },
    leave: unmount,
    widthPx: row.getBoundingClientRect().width,
    actionsPx: strip.getBoundingClientRect().width,
    ran,
  };
}

function openGap({ row, actionsPx }: Row): number {
  flushSync();
  return Number.parseFloat(row.style.translate) + actionsPx;
}

test("runs the full swipe when a closed row is swiped past its actions and a margin toward the start", async () => {
  const shown = await renderRow();

  swipeAcross(shown.row, -(shown.actionsPx + PAST_MARGIN_PX));

  expect(shown.ran).toEqual(["full swipe"]);
});

test("runs the full swipe on a swipe toward the start in right-to-left text", async () => {
  const shown = await renderRow({ dir: "rtl" });

  swipeAcross(shown.row, shown.actionsPx + PAST_MARGIN_PX);

  expect(shown.ran).toEqual(["full swipe"]);
});

test("only opens a closed row swiped just past its actions", async () => {
  const shown = await renderRow();

  swipeAcross(shown.row, -(shown.actionsPx + JUST_PAST_ACTIONS_PX));

  expect(shown.ran).toEqual([]);
  expect(openGap(shown)).toBeCloseTo(0);
});

interface Spot {
  readonly id: number;
  readonly across: number;
  readonly down?: number;
}

const FIRST = 7;
const SECOND = 8;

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
      clientX: box.x + box.width / 2 + across,
      clientY: box.y + box.height / 2 + down,
    }),
  );
}

test("runs nothing when a second finger lands before the first one swipes", async () => {
  const { row, widthPx, ran } = await renderRow();

  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointerdown", { id: SECOND, across: 40 });
  touch(row, "pointermove", { id: FIRST, across: -widthPx * FULL_SWIPE });
  touch(row, "pointerup", { id: FIRST, across: -widthPx * FULL_SWIPE });

  expect(ran).toEqual([]);
});

test("opens a row instead of running the full swipe when the finger ends farther down than across", async () => {
  const shown = await renderRow();
  const { row, widthPx, ran } = shown;
  const end = { id: FIRST, across: -widthPx * FULL_SWIPE, down: widthPx };

  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointermove", { id: FIRST, across: -12 });
  touch(row, "pointermove", end);
  touch(row, "pointerup", end);

  expect(ran).toEqual([]);
  expect(openGap(shown)).toBeCloseTo(0);
});

test("lets go of a swipe whose row goes away under the finger", async () => {
  const { row, widthPx, ran, showOnly } = await renderRow({
    rows: ["Seinen", "Slice of life"],
  });
  const end = { id: FIRST, across: -widthPx * FULL_SWIPE };
  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointermove", end);

  await showOnly(["Slice of life"]);
  const next = page
    .getByRole("listitem")
    .element()
    .querySelector("[data-swiped]");
  touch(next ?? document.body, "pointerup", end);

  expect(ran).toEqual([]);
});

function rowNamed(name: string): Element {
  const row = page
    .getByRole("listitem")
    .filter({ hasText: name })
    .element()
    .querySelector("[data-swiped]");
  if (row === null) {
    throw new Error(`no row ${name}`);
  }
  return row;
}

test("goes on with a swipe while the list is read again", async () => {
  const { row, widthPx, ran, showOnly } = await renderRow({
    rows: ["Seinen", "Slice of life"],
  });
  const end = { id: FIRST, across: -widthPx * FULL_SWIPE };
  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointermove", end);

  await showOnly(["Mystery", "Seinen", "Slice of life"]);
  touch(row, "pointerup", end);

  expect(ran).toEqual(["full swipe"]);
});

test("runs nothing when the finger lifts on another row than the one it swiped", async () => {
  const rows = ["Seinen", "Slice of life"];
  const shown = await renderRow({ rows });
  const { row, widthPx, ran, showOnly } = shown;
  const end = { id: FIRST, across: -widthPx * FULL_SWIPE };
  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointermove", end);

  await showOnly(rows.toReversed());
  touch(rowNamed("Slice of life"), "pointerup", end);

  expect(ran).toEqual([]);
  flushSync();
  expect(Number.parseFloat(row.style.translate)).toBe(0);
});

for (const ending of ["pointerup", "pointercancel"] as const) {
  test(`puts a swiped row back and runs nothing on a ${ending} outside the list`, async () => {
    const { row, widthPx, ran } = await renderRow();
    const end = { id: FIRST, across: -widthPx * FULL_SWIPE };
    touch(row, "pointerdown", { id: FIRST, across: 0 });
    touch(row, "pointermove", end);

    touch(document.body, ending, end);

    flushSync();
    expect(ran).toEqual([]);
    expect(Number.parseFloat(row.style.translate)).toBe(0);
  });
}

test("listens to the page no longer once it is left with a finger on a row", async () => {
  const { row, widthPx, leave } = await renderRow();
  const listeners = pageListeners();
  touch(row, "pointerdown", { id: FIRST, across: 0 });
  touch(row, "pointermove", { id: FIRST, across: -widthPx * FULL_SWIPE });
  const held = listeners.left().length;

  await leave();

  expect(held).toBeGreaterThan(0);
  expect(listeners.left()).toEqual([]);
});

test("runs nothing on a full swipe toward the end", async () => {
  const shown = await renderRow({ canSwipe: () => true });

  swipeAcross(shown.row, shown.widthPx * FULL_SWIPE);

  expect(shown.ran).toEqual([]);
});

test("only opens the row on a short swipe", async () => {
  const shown = await renderRow();

  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);

  expect(shown.ran).toEqual([]);
});

test("keeps an open row open when it is swiped a little further toward the start", async () => {
  const shown = await renderRow();
  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);

  swipeAcross(shown.row, -NUDGE_PX);

  expect(shown.ran).toEqual([]);
  expect(openGap(shown)).toBeCloseTo(0);
});

test("runs the full swipe when an open row is swiped on past the margin", async () => {
  const shown = await renderRow();
  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);

  swipeAcross(shown.row, -PAST_MARGIN_PX);

  expect(shown.ran).toEqual(["full swipe"]);
});

function actionNamed(name: string): HTMLElement {
  const action = page.getByRole("button", { name }).element();
  if (!(action instanceof HTMLElement)) {
    throw new Error(`no ${name} action`);
  }
  return action;
}

for (const { dir, toward } of [
  { dir: "ltr", toward: -1 },
  { dir: "rtl", toward: 1 },
] as const) {
  test(`takes a press on an action from the moment the row opens, while it still slides off it, in ${dir} text`, async () => {
    const shown = await renderRow({ dir });

    swipeAcross(shown.row, toward * shown.widthPx * SHORT_SWIPE);
    flushSync();

    const rename = actionNamed("rename Seinen");
    expect(transitionsOn(shown.row)).toHaveLength(1);
    expect(rename.contains(touchedAt(rename))).toBe(true);
  });
}

test("takes no press on an action from the moment the row closes, while it still slides back over it", async () => {
  const shown = await renderRow();
  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);
  flushSync();
  await Promise.all(shown.row.getAnimations().map((each) => each.finished));

  shown.row.click();
  flushSync();

  const remove = actionNamed("delete Seinen");
  expect(transitionsOn(shown.row)).toHaveLength(1);
  expect(remove.contains(touchedAt(remove))).toBe(false);
});

test("closes an open row pressed beside its actions, and runs nothing", async () => {
  const shown = await renderRow();
  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);
  flushSync();
  await Promise.all(shown.row.getAnimations().map((each) => each.finished));

  await page
    .getByRole("listitem")
    .click({ position: { x: JUST_PAST_ACTIONS_PX, y: JUST_PAST_ACTIONS_PX } });
  flushSync();

  expect(Number.parseFloat(shown.row.style.translate)).toBe(0);
  expect(shown.ran).toEqual([]);
});

test("runs the full swipe when a finger on an open row beside its actions swipes on past the margin", async () => {
  const shown = await renderRow();
  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);
  flushSync();
  const { left, top } = shown.row.parentElement?.getBoundingClientRect() ?? {
    left: 0,
    top: 0,
  };
  const beside = document.elementFromPoint(
    left + JUST_PAST_ACTIONS_PX,
    top + JUST_PAST_ACTIONS_PX,
  );

  swipeAcross(beside ?? document.body, -PAST_MARGIN_PX);

  expect(shown.ran).toEqual(["full swipe"]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await forgetMotionStates();
});

interface Settling {
  readonly row: readonly { readonly ms: number; readonly easing: string }[];
  readonly actions: readonly { readonly ms: number; readonly easing: string }[];
}

async function openedOn(
  platform: Platform,
  screen: { width: number; height: number } = PHONE,
): Promise<Settling> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  const shown = await renderRow();
  const strip = shown.row.nextElementSibling;
  if (strip === null) {
    throw new Error("the row has no actions");
  }

  swipeAcross(shown.row, -shown.widthPx * SHORT_SWIPE);
  flushSync();

  const timing = ({ ms, easing }: { ms: number; easing: string }) => ({
    ms,
    easing,
  });
  return {
    row: transitionsOn(shown.row).map(timing),
    actions: transitionsOn(strip).map(timing),
  };
}

test("settles an Android phone row on the spatial spring as its actions fade in on effects", async () => {
  expect(await openedOn("android")).toEqual({
    row: [{ ms: 450, easing: easingToken("spatial") }],
    actions: [{ ms: 233, easing: easingToken("effects") }],
  });
});

for (const [state, enter] of [
  ["under reduced motion", reduceMotionInTheMediaQuery],
  ["once the phone removes animations", removeAnimationsOnThePhone],
  [
    "with Sheets and menus off",
    () => {
      holdStill("sheets");
    },
  ],
] as const) {
  test(`puts an Android phone row and its actions in place at once ${state}`, async () => {
    await enter();

    expect(await openedOn("android")).toEqual({ row: [], actions: [] });
  });
}

for (const { where, platform, screen } of OTHER_THAN_ANDROID_PHONES) {
  for (const [state, enter] of [
    ["", () => undefined],
    [
      " with Sheets and menus off",
      () => {
        holdStill("sheets");
      },
    ],
    [
      " with Navigation off",
      () => {
        holdStill("navigation");
      },
    ],
  ] as const) {
    test(`keeps ${where}'s row settling over the slide on the plain ease${state}`, async () => {
      enter();

      expect(await openedOn(platform, screen)).toEqual({
        row: [{ ms: 350, easing: "ease" }],
        actions: [{ ms: 350, easing: "ease" }],
      });
    });
  }

  test(`puts ${where}'s row in place at once under reduced motion`, async () => {
    await reduceMotionInTheMediaQuery();

    expect(await openedOn(platform, screen)).toEqual({ row: [], actions: [] });
  });
}
