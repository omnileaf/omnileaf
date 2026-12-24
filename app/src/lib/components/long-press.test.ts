import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { LongPress } from "./long-press.ts";

const HELD_MS = 500;
const LATE_RELEASE_MS = 1_500;
const STALL_MS = 1_200;
const TOUCH_HANDOVER_MS = 10;
const WAITS_FOR_A_TOUCH_MS = 50;
const LONGER_THAN_THE_WAIT_MS = 60;
const SLIGHTLY_LATE_MS = 30;
const SOON_MS = 120;
const VERY_LATE_MS = 120;
const LONGEST_DELAY_MS = 300;
const FINGER_DOWN_AT = 10_000;

function press(pointerType: string): PointerEvent {
  return new PointerEvent("pointerdown", { pointerType });
}

function fingerEvent(type: string, afterMs: number): PointerEvent {
  const event = new PointerEvent(type, { pointerType: "touch" });
  Object.defineProperty(event, "timeStamp", {
    value: FINGER_DOWN_AT + afterMs,
  });
  return event;
}

let stalledMs = 0;

/** Fake timers run on time, so a page busy past a timer shows as a clock that has moved on by more. */
function stallThePage(byMs = STALL_MS): void {
  stalledMs += byMs;
}

function runEveryTimerLate(byMs: number): void {
  const startOnTime = window.setTimeout.bind(window);
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    run: () => void,
    afterMs: number,
  ) => startOnTime(run, afterMs + byMs)) as typeof setTimeout);
}

function click(): MouseEvent {
  return new MouseEvent("click", { cancelable: true, detail: 1 });
}

function keyboardClick(): MouseEvent {
  return new MouseEvent("click", { cancelable: true, detail: 0 });
}

beforeEach(() => {
  vi.useFakeTimers();
  stalledMs = 0;
  vi.spyOn(performance, "now").mockImplementation(() => Date.now() + stalledMs);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("calls back once a finger has been held for the hold time", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(press("touch"), onHeld);

  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).toHaveBeenCalledOnce();
});

test("doesn't call back for a finger lifted before the hold time", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(press("touch"), onHeld);

  vi.advanceTimersByTime(HELD_MS - 1);
  longPress.released();
  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).not.toHaveBeenCalled();
});

test("doesn't call back for a mouse button held down", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(press("mouse"), onHeld);

  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).not.toHaveBeenCalled();
});

test("swallows the click a long press ends with", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  const ending = click();

  longPress.clicked(ending);

  expect(ending.defaultPrevented).toBe(true);
});

test("lets through the click after a tap", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  longPress.released();
  const tap = click();

  longPress.clicked(tap);

  expect(tap.defaultPrevented).toBe(false);
});

test("lets through the next press's click when a long press ended without one", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  longPress.pointerWentDown();
  const nextTap = click();

  longPress.clicked(nextTap);

  expect(nextTap.defaultPrevented).toBe(false);
});

test("waits as long as the hold time asked for when the press starts", () => {
  let heldMs = HELD_MS;
  const longPress = new LongPress(() => heldMs);
  const onHeld = vi.fn();
  heldMs = HELD_MS * 2;
  longPress.pressed(press("touch"), onHeld);

  vi.advanceTimersByTime(HELD_MS);
  expect(onHeld).not.toHaveBeenCalled();
  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).toHaveBeenCalledOnce();
});

test("counts as held once a finger has been held for the hold time", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pointerWentDown();
  longPress.pressed(press("touch"), () => undefined);

  vi.advanceTimersByTime(HELD_MS);

  expect(longPress.wasHeld).toBe(true);
});

test("stops counting as held when the next finger goes down", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);

  longPress.pointerWentDown();

  expect(longPress.wasHeld).toBe(false);
});

test("swallows the click a long press ends with, however late it comes", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS + LATE_RELEASE_MS);
  const ending = click();

  longPress.clicked(ending);

  expect(ending.defaultPrevented).toBe(true);
});

test("lets a keyboard or assistive click through after a long press that never got its release click", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  const activation = keyboardClick();

  longPress.clicked(activation);

  expect(activation.defaultPrevented).toBe(false);
});

test("lets the click after a keyboard activation through too", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  longPress.clicked(keyboardClick());
  const tap = click();

  longPress.clicked(tap);

  expect(tap.defaultPrevented).toBe(false);
});

test("swallows the release of a second long press after the first was released", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  longPress.clicked(click());
  longPress.pointerWentDown();
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  const ending = click();

  longPress.clicked(ending);

  expect(ending.defaultPrevented).toBe(true);
});

test("swallows only the release of the latest long press when the first never got one", () => {
  const longPress = new LongPress(() => HELD_MS);
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  longPress.pointerWentDown();
  longPress.pressed(press("touch"), () => undefined);
  vi.advanceTimersByTime(HELD_MS);
  longPress.clicked(click());
  const next = click();

  longPress.clicked(next);

  expect(next.defaultPrevented).toBe(false);
});

test("cancels a hold when a coalesced move travelled past the slop before returning", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  const excursion = new PointerEvent("pointermove", { clientY: 12 });
  const returned = new PointerEvent("pointermove");
  Object.defineProperty(returned, "getCoalescedEvents", {
    value: () => [excursion],
  });
  longPress.pressed(press("touch"), onHeld);

  longPress.moved(returned, (travel) => travel > 10);
  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).not.toHaveBeenCalled();
});

test("uses the delivered position when a plain move has no coalesced samples", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  const moved = new PointerEvent("pointermove", { clientY: 12 });
  Object.defineProperty(moved, "getCoalescedEvents", { value: undefined });
  longPress.pressed(press("touch"), onHeld);

  longPress.moved(moved, (travel) => travel > 10);
  vi.advanceTimersByTime(HELD_MS);

  expect(onHeld).not.toHaveBeenCalled();
});

test("swallows only the owning pointer's release after movement cancels the hold", () => {
  const longPress = new LongPress(() => HELD_MS);
  const origin = { pointerType: "touch", pointerId: 7, isPrimary: true };
  const other = { pointerType: "touch", pointerId: 8 };
  const onHeld = vi.fn();
  const onOtherHeld = vi.fn();
  const pointerClick = { cancelable: true, detail: 1 };
  const stray = new PointerEvent("click", { ...other, ...pointerClick });
  const activation = keyboardClick();
  const ending = new PointerEvent("click", { ...origin, ...pointerClick });
  longPress.pressed(new PointerEvent("pointerdown", origin), onHeld);

  longPress.moved(
    new PointerEvent("pointermove", { ...origin, clientY: 12 }),
    (travel) => travel > 10,
  );
  longPress.pointerWentDown(new PointerEvent("pointerdown", other));
  longPress.pressed(new PointerEvent("pointerdown", other), onOtherHeld);
  longPress.released(new PointerEvent("pointerup", other));
  longPress.clicked(stray);
  longPress.clicked(activation);
  vi.advanceTimersByTime(HELD_MS);
  longPress.released(new PointerEvent("pointerup", origin));
  longPress.clicked(ending);

  expect(onHeld).not.toHaveBeenCalled();
  expect(onOtherHeld).not.toHaveBeenCalled();
  expect(stray.defaultPrevented).toBe(false);
  expect(activation.defaultPrevented).toBe(false);
  expect(ending.defaultPrevented).toBe(true);
});

test("calls back on the release when the finger was held for the hold time but the timer never ran", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  const ending = click();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  longPress.released(fingerEvent("pointerup", HELD_MS));
  longPress.clicked(ending);
  vi.advanceTimersByTime(STALL_MS);

  expect(onHeld).toHaveBeenCalledOnce();
  expect(ending.defaultPrevented).toBe(true);
});

test("calls back once when the timer ran before the release", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  vi.advanceTimersByTime(HELD_MS);
  longPress.released(fingerEvent("pointerup", LATE_RELEASE_MS));

  expect(onHeld).toHaveBeenCalledOnce();
});

test("measures the release against the hold time asked for when the press started", () => {
  let heldMs = HELD_MS;
  const longPress = new LongPress(() => heldMs);
  const onHeld = vi.fn();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);
  heldMs = HELD_MS / 2;

  longPress.released(fingerEvent("pointerup", HELD_MS - 1));

  expect(onHeld).not.toHaveBeenCalled();
});

test.each(["pointercancel", "pointerleave"])(
  "doesn't call back for a %s after the hold time",
  (ending) => {
    const longPress = new LongPress(() => HELD_MS);
    const onHeld = vi.fn();
    longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

    longPress.released(fingerEvent(ending, HELD_MS));
    vi.advanceTimersByTime(STALL_MS);

    expect(onHeld).not.toHaveBeenCalled();
  },
);

test("doesn't call back on a late release when the finger moved away first", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  const moved = new PointerEvent("pointermove", { clientY: 12 });
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  longPress.moved(moved, (travel) => travel > 10);
  longPress.released(fingerEvent("pointerup", HELD_MS));

  expect(onHeld).not.toHaveBeenCalled();
});

test("takes a tap as a tap when an overdue timer runs before its waiting release", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  const tap = click();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  stallThePage();
  vi.advanceTimersByTime(HELD_MS + TOUCH_HANDOVER_MS);
  longPress.released(fingerEvent("pointerup", HELD_MS - 1));
  longPress.clicked(tap);
  vi.advanceTimersByTime(STALL_MS);

  expect(onHeld).not.toHaveBeenCalled();
  expect(tap.defaultPrevented).toBe(false);
});

test("calls back once for an overdue timer when the finger is still down", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  stallThePage();
  vi.advanceTimersByTime(HELD_MS + WAITS_FOR_A_TOUCH_MS);
  const heldBeforeTheRelease = onHeld.mock.calls.length;
  longPress.released(fingerEvent("pointerup", LATE_RELEASE_MS));

  expect(heldBeforeTheRelease).toBe(1);
  expect(onHeld).toHaveBeenCalledOnce();
});

test("takes a tap as a tap when the page is busy again before its waiting release", () => {
  const longPress = new LongPress(() => HELD_MS);
  const onHeld = vi.fn();
  longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

  stallThePage();
  vi.advanceTimersByTime(HELD_MS + TOUCH_HANDOVER_MS);
  stallThePage(LONGER_THAN_THE_WAIT_MS);
  vi.advanceTimersByTime(WAITS_FOR_A_TOUCH_MS);
  longPress.released(fingerEvent("pointerup", HELD_MS - 1));
  vi.advanceTimersByTime(STALL_MS);

  expect(onHeld).not.toHaveBeenCalled();
});

test.each([
  { page: "slightly", lateMs: SLIGHTLY_LATE_MS, delayMs: SOON_MS },
  { page: "very", lateMs: VERY_LATE_MS, delayMs: LONGEST_DELAY_MS },
])(
  "calls back within $delayMs ms of the hold time on a $page busy page that runs every timer $lateMs ms late",
  ({ lateMs, delayMs }) => {
    const longPress = new LongPress(() => HELD_MS);
    const onHeld = vi.fn();
    runEveryTimerLate(lateMs);
    longPress.pressed(fingerEvent("pointerdown", 0), onHeld);

    vi.advanceTimersByTime(HELD_MS + delayMs);

    expect(onHeld).toHaveBeenCalledOnce();
  },
);

test("leaves the click alone after a long touch with nothing to call back", () => {
  const longPress = new LongPress(() => HELD_MS);
  const ending = click();
  longPress.pressed(fingerEvent("pointerdown", 0));

  longPress.released(fingerEvent("pointerup", HELD_MS));
  longPress.clicked(ending);

  expect(longPress.wasHeld).toBe(false);
  expect(ending.defaultPrevented).toBe(false);
});
