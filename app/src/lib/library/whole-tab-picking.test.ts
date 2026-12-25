import { expect, test, vi } from "vitest";

import type { IpcError } from "#lib/ipc/bindings.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { type SeriesIdsRead, WholeTabPicking } from "./whole-tab-picking";

const LISTED = ["first", "second", "third", "fourth"] as SeriesId[];
const [FIRST, SECOND, THIRD, FOURTH] = LISTED as [
  SeriesId,
  SeriesId,
  SeriesId,
  SeriesId,
];
const ELSEWHERE = "elsewhere" as SeriesId;
const REFUSED: IpcError = { code: "internal", message: "refused" };

function answering(...reads: Promise<SeriesIdsRead>[]) {
  const selection = new Selection<SeriesId>();
  selection.begin();
  const onFailure = vi.fn<(error: IpcError) => void>();
  const answers = [...reads];
  const read = vi.fn(
    () =>
      answers.shift() ??
      Promise.resolve<SeriesIdsRead>({ status: "ok", data: LISTED }),
  );
  const picking = new WholeTabPicking(selection, { read, onFailure });
  return { selection, picking, onFailure, read };
}

function heldAnswer() {
  return Promise.withResolvers<SeriesIdsRead>();
}

test("picks every series the tab lists and keeps the picks made elsewhere", async () => {
  const { selection, picking } = answering();
  selection.toggle(ELSEWHERE);

  await picking.selectAll();

  expect(selection.picked).toEqual([ELSEWHERE, ...LISTED]);
});

test("turns the whole tab around and leaves the picks made elsewhere", async () => {
  const { selection, picking } = answering();
  for (const picked of [ELSEWHERE, FIRST, THIRD]) {
    selection.toggle(picked);
  }

  await picking.invert();

  expect(selection.picked).toEqual([ELSEWHERE, SECOND, FOURTH]);
});

test("reads nothing until it is asked to pick", () => {
  const { read } = answering();

  expect(read).not.toHaveBeenCalled();
});

test("follows the last of two taps made before an answer", async () => {
  const held = heldAnswer();
  const { selection, picking } = answering(held.promise);
  selection.toggle(FIRST);

  const picked = picking.selectAll();
  const inverted = picking.invert();
  await inverted;
  held.resolve({ status: "ok", data: LISTED });
  await picked;

  expect(selection.picked).toEqual([SECOND, THIRD, FOURTH]);
});

test("keeps what a tap made of a series while the answer was on its way", async () => {
  const held = heldAnswer();
  const { selection, picking } = answering(held.promise);
  selection.toggle(FIRST);

  const picked = picking.selectAll();
  selection.toggle(FIRST);
  held.resolve({ status: "ok", data: LISTED });
  await picked;

  expect(selection.picked).toEqual([SECOND, THIRD, FOURTH]);
});

test("does not turn a series around that a tap picked while the answer was on its way", async () => {
  const held = heldAnswer();
  const { selection, picking } = answering(held.promise);

  const inverted = picking.invert();
  selection.toggle(SECOND);
  held.resolve({ status: "ok", data: LISTED });
  await inverted;

  expect(selection.picked).toEqual([SECOND, FIRST, THIRD, FOURTH]);
});

test.for<{ name: string; leave: (selection: Selection<SeriesId>) => void }>([
  {
    name: "selecting ended",
    leave: (selection) => {
      selection.end();
    },
  },
  {
    name: "selecting ended and started again",
    leave: (selection) => {
      selection.end();
      selection.begin();
    },
  },
])("drops an answer that arrives once $name", async ({ leave }) => {
  const held = heldAnswer();
  const { selection, picking } = answering(held.promise);

  const picked = picking.selectAll();
  leave(selection);
  held.resolve({ status: "ok", data: LISTED });
  await picked;

  expect(selection.count).toBe(0);
});

test("drops an answer that arrives once one series alone was chosen", async () => {
  const held = heldAnswer();
  const { selection, picking } = answering(held.promise);

  const picked = picking.selectAll();
  selection.chooseOnly(THIRD);
  held.resolve({ status: "ok", data: LISTED });
  await picked;

  expect(selection.picked).toEqual([THIRD]);
});

test("changes nothing and tells of a list that could not be read", async () => {
  const { selection, picking, onFailure } = answering(
    Promise.resolve({ status: "error", error: REFUSED }),
  );
  selection.toggle(SECOND);

  await picking.selectAll();

  expect(selection.picked).toEqual([SECOND]);
  expect(onFailure.mock.calls).toEqual([[REFUSED]]);
});

test("says nothing of a list that could not be read once selecting ended", async () => {
  const held = heldAnswer();
  const { selection, picking, onFailure } = answering(held.promise);

  const picked = picking.selectAll();
  selection.end();
  held.resolve({ status: "error", error: REFUSED });
  await picked;

  expect(onFailure).not.toHaveBeenCalled();
});
