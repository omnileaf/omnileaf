import { afterEach, expect, test } from "vitest";

import { ACT_PAST_OPEN_PX, RowSwipe } from "./row-swipe.svelte";

const NARROW_ROW_PX = 288;
const CAPSULE = { revealPx: () => 112, actPastOpenPx: ACT_PAST_OPEN_PX };

let row: HTMLElement | undefined;

afterEach(() => {
  row?.remove();
});

function narrowRow(): HTMLElement {
  row = document.createElement("div");
  row.style.inlineSize = `${String(NARROW_ROW_PX)}px`;
  document.body.append(row);
  return row;
}

function finger(type: string, clientX: number): PointerEvent {
  return new PointerEvent(type, { pointerType: "touch", clientX, clientY: 0 });
}

function swipeFrom(
  swipe: RowSwipe,
  target: HTMLElement,
  across: number,
): ReturnType<RowSwipe["released"]> {
  swipe.pressed(finger("pointerdown", 0), "book", target);
  swipe.moved(finger("pointermove", across));
  return swipe.released(CAPSULE);
}

test("acts on a swipe a margin past how far the row sat open", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipeFrom(swipe, target, 90);

  const outcome = swipeFrom(swipe, target, 60);

  expect(outcome).toEqual({ kind: "act", side: "towardEnd" });
});

test("acts on a swipe past half an open row when its action is the fixed one", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipe.pressed(finger("pointerdown", 0), "book", target);
  swipe.moved(finger("pointermove", 90));
  swipe.released();

  swipe.pressed(finger("pointerdown", 0), "book", target);
  swipe.moved(finger("pointermove", 40));
  const outcome = swipe.released();

  expect(outcome).toEqual({ kind: "act", side: "towardEnd" });
});

test("acts on a closed row only once its action is clear by the open margin when it asks to", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  const clearing = { ...CAPSULE, closedRowClearsItsActions: true };
  const swipeClosed = (across: number) => {
    swipe.pressed(finger("pointerdown", 0), "book", target);
    swipe.moved(finger("pointermove", across));
    return swipe.released(clearing).kind;
  };

  const outcomes = [swipeClosed(159)];
  swipe.close();
  outcomes.push(swipeClosed(160));

  expect(outcomes).toEqual(["reveal", "act"]);
});

test("acts on a closed row past half its width when it does not ask to clear its action", () => {
  const swipe = new RowSwipe(() => true);

  const outcome = swipeFrom(swipe, narrowRow(), 150);

  expect(outcome).toEqual({ kind: "act", side: "towardEnd" });
});

test("opens a row on its action without a swipe, toward its start in left-to-right text", () => {
  const swipe = new RowSwipe(() => true);

  swipe.reveal("book", "towardStart", narrowRow(), CAPSULE);

  expect({
    offset: swipe.offsetOf("book"),
    side: swipe.sideOf("book"),
    isRevealed: swipe.isRevealed("book"),
  }).toEqual({ offset: -112, side: "towardStart", isRevealed: true });
});

test("opens a row on its action toward its start in right-to-left text", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  target.dir = "rtl";

  swipe.reveal("book", "towardStart", target, CAPSULE);

  expect(swipe.offsetOf("book")).toBe(112);
});

test("lets the next tap through once a swipe ended without a click", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipeFrom(swipe, target, -60);
  swipe.pressed(finger("pointerdown", 0), "other", target);
  swipe.released(CAPSULE);
  const tap = new MouseEvent("click", { cancelable: true });

  swipe.clicked(tap, "other");

  expect(tap.defaultPrevented).toBe(false);
});

test("keeps a row still while it is dragged toward a side with no action", () => {
  const swipe = new RowSwipe((side) => side === "towardStart");
  swipe.pressed(finger("pointerdown", 0), "book", narrowRow());

  swipe.moved(finger("pointermove", 90));

  expect({
    offset: swipe.offsetOf("book"),
    side: swipe.sideOf("book"),
  }).toEqual({ offset: 0, side: undefined });
});

test("stops an open row at rest when it is dragged past it toward a side with no action", () => {
  const swipe = new RowSwipe((side) => side === "towardStart");
  const target = narrowRow();
  swipeFrom(swipe, target, -60);
  swipe.pressed(finger("pointerdown", 0), "book", target);

  swipe.moved(finger("pointermove", 200));

  expect(swipe.offsetOf("book")).toBe(0);
});

test("tells a drag short of acting from one past it, while the finger is still down", () => {
  const swipe = new RowSwipe(() => true);
  swipe.pressed(finger("pointerdown", 0), "book", narrowRow());

  swipe.moved(finger("pointermove", -60));
  const short = swipe.letGoOutcome("book");
  swipe.moved(finger("pointermove", -150));
  const past = swipe.letGoOutcome("book");

  expect([short, past]).toEqual([
    { kind: "reveal", side: "towardStart" },
    { kind: "act", side: "towardStart" },
  ]);
});

test("leaves the drag going on after telling what letting go would do", () => {
  const swipe = new RowSwipe(() => true);
  swipe.pressed(finger("pointerdown", 0), "book", narrowRow());
  swipe.moved(finger("pointermove", 150));

  swipe.letGoOutcome("book");

  expect({
    isDragging: swipe.isDragging,
    released: swipe.released(),
  }).toEqual({
    isDragging: true,
    released: { kind: "act", side: "towardEnd" },
  });
});

test("tells a row at rest or another row's drag would do nothing", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipeFrom(swipe, target, -60);
  const resting = swipe.letGoOutcome("book");
  swipe.pressed(finger("pointerdown", 0), "other", target);
  swipe.moved(finger("pointermove", 150));

  expect([resting, swipe.letGoOutcome("book")]).toEqual([
    { kind: "rest" },
    { kind: "rest" },
  ]);
});
