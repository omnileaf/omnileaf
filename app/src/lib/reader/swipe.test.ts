import { expect, test } from "vitest";

import { Swipe } from "./swipe";

const MIN_DISTANCE_PX = 48;

type Point = readonly [x: number, y: number];

function pointer(type: string, [x, y]: Point): PointerEvent {
  return new PointerEvent(type, {
    clientX: x,
    clientY: y,
    pointerType: "touch",
  });
}

function startedAt(point: Point): Swipe {
  const swipe = new Swipe(MIN_DISTANCE_PX);
  swipe.started(pointer("pointerdown", point));
  return swipe;
}

function swipe(from: Point, to: Point): ReturnType<Swipe["ended"]> {
  return startedAt(from).ended(pointer("pointerup", to));
}

test("turns to the next page for a swipe from right to left", () => {
  const turn = swipe([300, 400], [200, 410]);

  expect(turn).toBe("next");
});

test("turns back for a swipe from left to right", () => {
  const turn = swipe([100, 400], [220, 390]);

  expect(turn).toBe("previous");
});

test("turns no page for a tap, a short drag or a mostly vertical one", () => {
  const turns = [
    swipe([200, 400], [200, 400]),
    swipe([200, 400], [200 - MIN_DISTANCE_PX + 1, 400]),
    swipe([200, 400], [140, 500]),
  ];

  expect(turns).toEqual([undefined, undefined, undefined]);
});

test("swallows the click a swipe ends with, and only that one", () => {
  const swiped = startedAt([300, 400]);
  swiped.ended(pointer("pointerup", [100, 400]));

  const clicks = [swiped.isClickASwipe(), swiped.isClickASwipe()];

  expect(clicks).toEqual([true, false]);
});

test("lets the late click of an earlier finger through, and still swallows its own", () => {
  const SWIPER = 7;
  const swiped = new Swipe(MIN_DISTANCE_PX);
  const swiper = (type: string, clientX: number): PointerEvent =>
    new PointerEvent(type, { pointerId: SWIPER, clientX, clientY: 400 });
  swiped.started(swiper("pointerdown", 300));
  swiped.ended(swiper("pointerup", 100));

  const clicks = [swiped.isClickASwipe(6), swiped.isClickASwipe(SWIPER)];

  expect(clicks).toEqual([false, true]);
});

test("lets the click after a tap through", () => {
  const tapped = startedAt([300, 400]);
  tapped.ended(pointer("pointerup", [302, 401]));

  expect(tapped.isClickASwipe()).toBe(false);
});

test("forgets a swipe the browser took over before it ended", () => {
  const taken = startedAt([300, 400]);

  taken.cancelled();

  expect(taken.ended(pointer("pointerup", [100, 400]))).toBeUndefined();
  expect(taken.isClickASwipe()).toBe(false);
});

test("follows a drag across while it lasts, and nothing mostly vertical", () => {
  const across = startedAt([300, 400]);
  const down = startedAt([300, 400]);

  const moves = [
    across.moved(pointer("pointermove", [260, 405])),
    across.moved(pointer("pointermove", [350, 395])),
    down.moved(pointer("pointermove", [290, 480])),
  ];

  expect(moves).toEqual([-40, 50, undefined]);
});

test("follows no drag before it starts or once it ends", () => {
  const swiped = new Swipe(MIN_DISTANCE_PX);
  const before = swiped.moved(pointer("pointermove", [200, 400]));
  swiped.started(pointer("pointerdown", [300, 400]));
  swiped.ended(pointer("pointerup", [100, 400]));

  const after = swiped.moved(pointer("pointermove", [80, 400]));

  expect([before, after]).toEqual([undefined, undefined]);
});

test("ignores the moves and the lift of a finger that didn't start it", () => {
  const swiped = startedAt([300, 400]);
  const other = (type: string, clientX: number): PointerEvent =>
    new PointerEvent(type, { pointerId: 7, clientX, clientY: 400 });

  const strayed = [
    swiped.moved(other("pointermove", 100)),
    swiped.ended(other("pointerup", 100)),
  ];
  const own = swiped.ended(pointer("pointerup", [200, 400]));

  expect(strayed).toEqual([undefined, undefined]);
  expect(own).toBe("next");
});

test("turns no page for a finger that landed before swipes count, whenever a busy page tells of it", () => {
  const down = pointer("pointerdown", [300, 400]);
  const toldBefore = new Swipe(MIN_DISTANCE_PX);
  toldBefore.started(down);
  toldBefore.countsFrom(down.timeStamp + 1);
  const toldAfter = new Swipe(MIN_DISTANCE_PX);
  toldAfter.countsFrom(down.timeStamp + 1);
  toldAfter.started(down);

  const turns = [toldBefore, toldAfter].map((swiped) =>
    swiped.ended(pointer("pointerup", [100, 400])),
  );

  expect(turns).toEqual([undefined, undefined]);
});

test("turns the page for a finger that landed once swipes count", () => {
  const down = pointer("pointerdown", [300, 400]);
  const swiped = new Swipe(MIN_DISTANCE_PX);
  swiped.countsFrom(down.timeStamp);
  swiped.started(down);

  expect(swiped.ended(pointer("pointerup", [100, 400]))).toBe("next");
});
