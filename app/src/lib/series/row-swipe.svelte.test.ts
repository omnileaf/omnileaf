import { afterEach, expect, test, vi } from "vitest";

import { pageListeners } from "../../../tests/components/page-listeners";

import { ACT_PAST_OPEN_PX, RowSwipe } from "./row-swipe.svelte";
import { isClearlySidewaysDrag } from "./swipe";

const NARROW_ROW_PX = 288;
const CAPSULE = { revealPx: () => 112, actPastOpenPx: ACT_PAST_OPEN_PX };

let row: HTMLElement | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  row?.remove();
});

function narrowRow(): HTMLElement {
  row = document.createElement("div");
  row.style.inlineSize = `${String(NARROW_ROW_PX)}px`;
  document.body.append(row);
  return row;
}

function finger(type: string, clientX: number): PointerEvent {
  return new PointerEvent(type, {
    pointerType: "touch",
    isPrimary: true,
    clientX,
    clientY: 0,
  });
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

interface Touching {
  readonly id: number;
  readonly across: number;
  readonly down?: number;
}

const FIRST = 7;
const SECOND = 8;

function oneOfTwo(
  type: string,
  { id, across, down = 0 }: Touching,
): PointerEvent {
  return new PointerEvent(type, {
    pointerType: "touch",
    pointerId: id,
    isPrimary: id === FIRST,
    clientX: across,
    clientY: down,
  });
}

function pressRow(
  swipe: RowSwipe,
  key: string,
  target: HTMLElement,
): (event: PointerEvent) => void {
  target.addEventListener("pointerdown", (event) => {
    swipe.pressed(event, key, target);
  });
  return (event) => {
    target.dispatchEvent(event);
  };
}

test("follows no finger once a second one lands before the first has begun a swipe", () => {
  const swipe = new RowSwipe(() => true);
  const press = pressRow(swipe, "book", narrowRow());
  press(oneOfTwo("pointerdown", { id: FIRST, across: 0 }));

  press(oneOfTwo("pointerdown", { id: SECOND, across: 230 }));
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -200 }));

  expect({
    offset: swipe.offsetOf("book"),
    isDragging: swipe.isDragging,
    released: swipe.released(),
  }).toEqual({ offset: 0, isDragging: false, released: { kind: "rest" } });
});

test("follows the next finger alone once two have lifted", () => {
  const swipe = new RowSwipe(() => true);
  const press = pressRow(swipe, "book", narrowRow());
  press(oneOfTwo("pointerdown", { id: FIRST, across: 0 }));
  press(oneOfTwo("pointerdown", { id: SECOND, across: 230 }));

  press(oneOfTwo("pointerdown", { id: FIRST, across: 0 }));
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -200 }));

  expect(swipe.released()).toEqual({ kind: "act", side: "towardStart" });
});

test("goes on with a swipe when a second finger lands during it", () => {
  const swipe = new RowSwipe(() => true);
  const press = pressRow(swipe, "book", narrowRow());
  press(oneOfTwo("pointerdown", { id: FIRST, across: 0 }));
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -60 }));

  press(oneOfTwo("pointerdown", { id: SECOND, across: 230 }));
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -200 }));

  expect(swipe.released()).toEqual({ kind: "act", side: "towardStart" });
});

test("opens a row instead of acting when its caller turns down the way the finger went", () => {
  const swipe = new RowSwipe(() => true);
  const clearlySideways = { ...CAPSULE, actsOn: isClearlySidewaysDrag };
  const swipeDown = (down: number) => {
    swipe.close();
    swipe.pressed(
      oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
      "book",
      narrowRow(),
    );
    swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -12 }));
    swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -230, down }));
    return [
      swipe.letGoOutcome("book", clearlySideways),
      swipe.released(clearlySideways),
    ].map(({ kind }) => kind);
  };

  expect([swipeDown(400), swipeDown(100)]).toEqual([
    ["reveal", "reveal"],
    ["act", "act"],
  ]);
});

test("keeps following the first finger's row when a second one is put down on another", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipe.pressed(
    oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
    "book",
    target,
  );
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: 60 }));

  swipe.pressed(
    oneOfTwo("pointerdown", { id: SECOND, across: 250 }),
    "other",
    target,
  );
  const isMovedBySecond = swipe.moved(
    oneOfTwo("pointermove", { id: SECOND, across: 20 }),
  );

  expect({
    isMovedBySecond,
    book: swipe.offsetOf("book"),
    other: swipe.offsetOf("other"),
  }).toEqual({ isMovedBySecond: false, book: 60, other: 0 });
});

test("follows a finger from its press until it lets go", () => {
  const swipe = new RowSwipe(() => true);
  const first = oneOfTwo("pointerup", { id: FIRST, across: 0 });
  const second = oneOfTwo("pointerup", { id: SECOND, across: 0 });
  swipe.pressed(
    oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
    "book",
    narrowRow(),
  );
  const whilePressed = [swipe.follows(first), swipe.follows(second)];

  swipe.released();

  expect([...whilePressed, swipe.follows(first)]).toEqual([true, false, false]);
});

test("starts afresh for a new first finger when the last one never let go", () => {
  const swipe = new RowSwipe(() => true);
  const target = narrowRow();
  swipe.pressed(
    oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
    "book",
    target,
  );
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -200 }));

  swipe.pressed(
    oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
    "book",
    target,
  );
  swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -1 }));

  expect(swipe.released()).toEqual({ kind: "rest" });
});

test("lets go of a finger once the row it pressed is gone, and of no other", () => {
  const swipe = new RowSwipe(() => true);
  const pressed = narrowRow();
  swipe.pressed(finger("pointerdown", 0), "book", pressed);
  swipe.moved(finger("pointermove", -200));

  swipe.watchRow(document.createElement("div"))();
  const afterOther = swipe.isDragging;
  swipe.watchRow(pressed)();

  expect([afterOther, swipe.isDragging, swipe.released().kind]).toEqual([
    true,
    false,
    "rest",
  ]);
});

for (const ending of ["pointerup", "pointercancel"]) {
  test(`lets the row go back on a ${ending} no row hears`, () => {
    const swipe = new RowSwipe(() => true);
    swipe.pressed(finger("pointerdown", 0), "book", narrowRow());
    swipe.moved(finger("pointermove", -200));

    window.dispatchEvent(finger(ending, -200));

    expect({
      offset: swipe.offsetOf("book"),
      isDragging: swipe.isDragging,
      released: swipe.released(),
    }).toEqual({ offset: 0, isDragging: false, released: { kind: "rest" } });
  });

  test(`goes on with a swipe on another finger's ${ending} no row hears`, () => {
    const swipe = new RowSwipe(() => true);
    const start = { id: FIRST, across: 0 };
    swipe.pressed(oneOfTwo("pointerdown", start), "book", narrowRow());
    swipe.moved(oneOfTwo("pointermove", { id: FIRST, across: -200 }));

    window.dispatchEvent(oneOfTwo(ending, { id: SECOND, across: 40 }));

    expect(swipe.released()).toEqual({ kind: "act", side: "towardStart" });
  });
}

for (const [ending, end] of [
  ["it is let go on its row", (swipe: RowSwipe) => swipe.released()],
  ["it lifts elsewhere", () => window.dispatchEvent(finger("pointerup", -200))],
  [
    "its row leaves the page",
    (swipe: RowSwipe, pressed: HTMLElement) => {
      swipe.watchRow(pressed)();
    },
  ],
  [
    "the next press begins and ends",
    (swipe: RowSwipe, pressed: HTMLElement) => {
      swipe.pressed(finger("pointerdown", 0), "other", pressed);
      swipe.released();
    },
  ],
] as const) {
  test(`listens to the page while a finger is down, and no longer once ${ending}`, () => {
    const listeners = pageListeners();
    const swipe = new RowSwipe(() => true);
    const pressed = narrowRow();

    swipe.pressed(finger("pointerdown", 0), "book", pressed);
    swipe.moved(finger("pointermove", -200));
    const held = listeners.left().length;
    end(swipe, pressed);

    expect(held).toBeGreaterThan(0);
    expect(listeners.left()).toEqual([]);
  });
}

test("waits for the drag its caller asks for", () => {
  const swipe = new RowSwipe(() => true);
  swipe.pressed(
    oneOfTwo("pointerdown", { id: FIRST, across: 0 }),
    "book",
    narrowRow(),
  );
  const diagonal = oneOfTwo("pointermove", {
    id: FIRST,
    across: -230,
    down: 215,
  });

  const outcomes = [
    swipe.moved(diagonal, isClearlySidewaysDrag),
    swipe.moved(diagonal),
  ];

  expect(outcomes).toEqual([false, true]);
});
