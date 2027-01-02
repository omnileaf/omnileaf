import type {
  CDPSession,
  ElementHandle,
  Locator,
  Page,
} from "@playwright/test";

import { boxOf, framesPassed } from "./fixtures.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Finger {
  readonly to: (x: number, y?: number) => Promise<void>;
  readonly release: () => Promise<void>;
  readonly at: () => Point;
}

export interface Moves {
  readonly steps: number;
  readonly afterEachMove?: () => Promise<void>;
}

export type TouchTarget = Pick<ElementHandle, "dispatchEvent">;

export const POINTER_TOUCH = {
  pointerType: "touch",
  pointerId: 7,
  isPrimary: true,
} as const;

const FINGER_ID = 1;
const TAPPING_FINGERS = [11, 12];

type Touching = "down" | "move" | "up";

async function steppingFinger(
  start: Point,
  { steps, afterEachMove }: Moves,
  send: (touching: Touching, at: Point) => Promise<void>,
): Promise<Finger> {
  let reached: Point = { x: 0, y: 0 };
  const at = () => ({ x: start.x + reached.x, y: start.y + reached.y });
  await send("down", at());
  return {
    to: async (x, y = reached.y) => {
      const from = reached;
      for (let step = 1; step <= steps; step += 1) {
        reached = {
          x: from.x + ((x - from.x) * step) / steps,
          y: from.y + ((y - from.y) * step) / steps,
        };
        await send("move", at());
        await afterEachMove?.();
      }
    },
    release: () => send("up", at()),
    at,
  };
}

const POINTER_EVENTS = {
  down: "pointerdown",
  move: "pointermove",
  up: "pointerup",
} as const satisfies Record<Touching, string>;

export function dispatchedFinger(
  target: TouchTarget,
  start: Point,
  moves: Moves,
): Promise<Finger> {
  return steppingFinger(start, moves, (touching, at) =>
    target.dispatchEvent(POINTER_EVENTS[touching], {
      ...POINTER_TOUCH,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}

const DEVTOOLS_TOUCHES = {
  down: "touchStart",
  move: "touchMove",
  up: "touchEnd",
} as const satisfies Record<Touching, string>;

/** Stays open until the page closes, since Chromium sets a page's slowed animations back to full speed when any session with it ends. */
function touchSession(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

export async function devToolsFinger(
  page: Page,
  start: Point,
  moves: Moves,
): Promise<Finger> {
  const session = await touchSession(page);
  return steppingFinger(start, moves, async (touching, at) => {
    await session.send("Input.dispatchTouchEvent", {
      type: DEVTOOLS_TOUCHES[touching],
      touchPoints: touching === "up" ? [] : [{ id: FINGER_ID, ...at }],
    });
  });
}

export async function fingerOn(
  page: Page,
  browserName: string,
  start: Point,
  moves: Moves,
): Promise<Finger> {
  if (browserName === "chromium") {
    return devToolsFinger(page, start, moves);
  }
  return dispatchedFinger(await drawnAt(page, start), start, moves);
}

/** Where a finger is heard once the element it landed on is gone, which is the page itself outside the window. */
async function heardAt(page: Page, spot: Point): Promise<ElementHandle> {
  const target = await page.evaluateHandle(
    ({ x, y }) => document.elementFromPoint(x, y) ?? document.documentElement,
    spot,
  );
  return target.asElement();
}

async function drawnAt(page: Page, spot: Point): Promise<ElementHandle> {
  const target = (
    await page.evaluateHandle(
      ({ x, y }) => document.elementFromPoint(x, y),
      spot,
    )
  ).asElement();
  if (target === null) {
    throw new Error("nothing is drawn under the finger");
  }
  return target;
}

export async function watchTrustedTouchEndings(
  page: Page,
): Promise<() => Promise<string[]>> {
  const endings = await page.evaluateHandle(() => {
    const seen: string[] = [];
    const remember = (event: Event) => {
      if (event.isTrusted) {
        seen.push(event.type);
      }
    };
    window.addEventListener("pointercancel", remember, { capture: true });
    window.addEventListener("click", remember, { capture: true });
    return seen;
  });
  return () => endings.jsonValue();
}

export async function tapWithVerticalExcursion(
  target: Locator,
  travel: number,
  tap: () => Promise<void> = () => target.tap(),
): Promise<void> {
  await target.evaluate((node, distance) => {
    window.addEventListener(
      "pointerdown",
      (event) => {
        const spot = event.target;
        if (
          !(event instanceof PointerEvent) ||
          event.pointerType !== "touch" ||
          !(spot instanceof Element) ||
          !node.contains(spot)
        ) {
          return;
        }
        for (const offset of [distance, 0]) {
          spot.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              pointerId: event.pointerId,
              pointerType: event.pointerType,
              isPrimary: true,
              clientX: event.clientX,
              clientY: event.clientY + offset,
            }),
          );
        }
      },
      { once: true },
    );
  }, travel);
  await tap();
}

/** Touches where a control is drawn, whatever takes the touch there. */
export async function tapWhereDrawn(target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await boxOf(target);
  await target.page().touchscreen.tap(x + width / 2, y + height / 2);
}

export interface TwoFingers {
  readonly spreadTo: (halfGap: number) => Promise<void>;
  readonly release: () => Promise<void>;
}

const SPREAD_STEPS = 8;

/** Chromium multiplies the points it is sent by the page's pinched scale, so each is divided by that scale to stay under one place on the glass. */
export async function twoFingersOn(
  page: Page,
  middle: Point,
  halfGap: number,
): Promise<TwoFingers> {
  const session = await touchSession(page);
  let reached = halfGap;
  const send = async (type: "touchStart" | "touchMove"): Promise<void> => {
    await framesPassed(page);
    const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: [-reached, reached].map((away, id) => ({
        id,
        x: middle.x / scale,
        y: (middle.y + away) / scale,
      })),
    });
  };
  await send("touchStart");
  return {
    spreadTo: async (wanted) => {
      const from = reached;
      for (let step = 1; step <= SPREAD_STEPS; step += 1) {
        reached = from + ((wanted - from) * step) / SPREAD_STEPS;
        await send("touchMove");
      }
    },
    release: async () => {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await framesPassed(page);
    },
  };
}

export interface Hand {
  readonly down: (finger: number, at: Point) => Promise<void>;
  readonly move: (finger: number, at: Point) => Promise<void>;
  readonly up: (finger: number) => Promise<void>;
}

/** Fingers put down and lifted one by one, each keeping the element it landed on while that is on the page, as a real touch does. */
export async function handOn(page: Page, browserName: string): Promise<Hand> {
  return browserName === "chromium" ? devToolsHand(page) : dispatchedHand(page);
}

/** Chromium ends the touches it is told of, and keeps one down that a move leaves out. */
async function devToolsHand(page: Page): Promise<Hand> {
  const session = await touchSession(page);
  const touching = new Map<number, Point>();
  const send = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: ReadonlyMap<number, Point>,
  ) => {
    await session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: [...points].map(([id, at]) => ({ id, ...at })),
    });
  };
  return {
    down: async (finger, at) => {
      touching.set(finger, at);
      await send("touchStart", touching);
    },
    move: async (finger, at) => {
      touching.set(finger, at);
      await send("touchMove", touching);
    },
    up: async (finger) => {
      const at = touching.get(finger);
      if (at === undefined) {
        throw new Error("the finger is not down");
      }
      touching.delete(finger);
      await send("touchEnd", new Map([[finger, at]]));
    },
  };
}

function dispatchedHand(page: Page): Hand {
  interface Landed {
    readonly target: ElementHandle;
    readonly isPrimary: boolean;
    readonly at: Point;
  }
  const touching = new Map<number, Landed>();
  const send = async (finger: number, type: string): Promise<void> => {
    const landed = touching.get(finger);
    if (landed === undefined) {
      throw new Error("the finger is not down");
    }
    const isOnPage = await landed.target.evaluate((node) => node.isConnected);
    const target = isOnPage ? landed.target : await heardAt(page, landed.at);
    await target.dispatchEvent(type, {
      pointerType: "touch",
      pointerId: finger,
      isPrimary: landed.isPrimary,
      clientX: landed.at.x,
      clientY: landed.at.y,
    });
  };
  return {
    down: async (finger, at) => {
      const target = await drawnAt(page, at);
      touching.set(finger, { target, isPrimary: touching.size === 0, at });
      await send(finger, "pointerdown");
    },
    move: async (finger, at) => {
      const landed = touching.get(finger);
      if (landed !== undefined) {
        touching.set(finger, { ...landed, at });
      }
      await send(finger, "pointermove");
    },
    up: async (finger) => {
      await send(finger, "pointerup");
      touching.delete(finger);
    },
  };
}

/** Taps twice with a finger's events in one task, and has another finger land right after when told where, before any frame is drawn. */
export async function dispatchTaps(
  page: Page,
  at: Point,
  { landing }: { readonly landing?: Point } = {},
): Promise<void> {
  await page.evaluate(
    ({ at, landing, ids }) => {
      const send = (type: string, { x, y }: Point, pointerId: number): void => {
        document.elementFromPoint(x, y)?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            pointerType: "touch",
            isPrimary: true,
            pointerId,
            detail: type === "click" ? 1 : 0,
          }),
        );
      };
      for (const pointerId of ids) {
        for (const type of ["pointerdown", "pointerup", "click"]) {
          send(type, at, pointerId);
        }
      }
      if (landing !== undefined) {
        send("pointerdown", landing, Math.max(...ids) + 1);
      }
    },
    { at, landing, ids: TAPPING_FINGERS },
  );
}
