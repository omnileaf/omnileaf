import type { ElementHandle, Locator, Page } from "@playwright/test";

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

export async function devToolsFinger(
  page: Page,
  start: Point,
  moves: Moves,
): Promise<Finger> {
  const session = await page.context().newCDPSession(page);
  return steppingFinger(start, moves, async (touching, at) => {
    await session.send("Input.dispatchTouchEvent", {
      type: DEVTOOLS_TOUCHES[touching],
      touchPoints: touching === "up" ? [] : [{ id: FINGER_ID, ...at }],
    });
    if (touching === "up") {
      await session.detach();
    }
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
  const target = (
    await page.evaluateHandle(
      ({ x, y }) => document.elementFromPoint(x, y),
      start,
    )
  ).asElement();
  if (target === null) {
    throw new Error("nothing is drawn under the finger");
  }
  return dispatchedFinger(target, start, moves);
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
  await target.tap();
}
