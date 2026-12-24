import type { Locator, Page } from "@playwright/test";
import { setTimeout as delay } from "node:timers/promises";

import { boxOf, framesPassed } from "./fixtures.ts";
import { type Point, POINTER_TOUCH } from "./touch-finger.ts";

const FINGER_ID = 1;
export const BUSY_MS = 1_200;
const BUSY_PATH = "/busy-page";

export type BusyFrom = "the press" | "before the press is handled";

export interface BusyHold {
  readonly heldMs: number;
  readonly busyFrom?: BusyFrom;
}

export interface HandedOverTouch {
  readonly heldMs: number;
  readonly across?: number;
  readonly movesOnlyAtTheLift?: boolean;
}

export async function centreOf(target: Locator): Promise<Point> {
  await target.evaluate((shown) => {
    shown.scrollIntoView({ block: "center" });
  });
  await framesPassed(target.page());
  const box = await boxOf(target);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Blocks the page's main thread from the next press until the returned function frees it, on a request it waits for, since a loop would also take the processor from the browser that has the lift to deliver. */
export async function keepBusyFromThePress(
  page: Page,
  from: BusyFrom = "the press",
): Promise<() => void> {
  const freed = Promise.withResolvers<undefined>();
  await page.route(`**${BUSY_PATH}`, async (route) => {
    await freed.promise;
    await route.fulfill({ body: "" });
  });
  await page.evaluate(
    ({ path, capture }) => {
      window.addEventListener(
        "pointerdown",
        () => {
          const waitedFor = new XMLHttpRequest();
          waitedFor.open("GET", path, false);
          waitedFor.send();
        },
        { capture, once: true },
      );
    },
    { path: BUSY_PATH, capture: from !== "the press" },
  );
  return () => {
    freed.resolve(undefined);
  };
}

/** Waits outside the page between touches, since Playwright's own wait asks the busy page and would send the lift only once it is free. */
async function touchABusyPage(
  page: Page,
  at: Point,
  { heldMs, busyFrom = "the press" }: BusyHold,
): Promise<void> {
  const free = await keepBusyFromThePress(page, busyFrom);
  const session = await page.context().newCDPSession(page);
  const pressedAtMs = Date.now();
  const send = (
    type: "touchStart" | "touchEnd",
    afterMs: number,
    point?: Point,
  ) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point === undefined ? [] : [{ id: FINGER_ID, ...point }],
      timestamp: (pressedAtMs + afterMs) / 1000,
    });

  const handled = [send("touchStart", 0, at)];
  await delay(heldMs);
  handled.push(send("touchEnd", heldMs));
  await delay(BUSY_MS - heldMs);
  free();
  await Promise.all(handled);
  await session.detach();
  await framesPassed(page);
}

/** Sends the events a page that was busy gets, the whole touch in one go, each stamped with when the finger moved, for WebKit, which takes no touches from DevTools, and for a touch that must not count as held, since a browser can now and then hand a real lift over late. */
export async function handOverAtOnce(
  target: Locator,
  { heldMs, across = 0, movesOnlyAtTheLift = false }: HandedOverTouch,
): Promise<void> {
  const page = target.page();
  const at = await centreOf(target);
  await page.evaluate(
    async ({ from, travel, held, finger, hearsTheMove }) => {
      const pressedAt = performance.now() - held;
      const pressed = document.elementFromPoint(from.x, from.y);
      const send = (
        type: string,
        x: number,
        stamp: number,
        to: Element | null = pressed,
      ) => {
        const event = new PointerEvent(type, {
          ...finger,
          bubbles: type !== "pointerleave",
          cancelable: true,
          composed: true,
          clientX: x,
          clientY: from.y,
        });
        Object.defineProperty(event, "timeStamp", { value: stamp });
        to?.dispatchEvent(event);
      };
      send("pointerdown", from.x, pressedAt);
      if (hearsTheMove) {
        send("pointermove", from.x + travel, pressedAt + held);
      }
      const lifted = pressedAt + held;
      send("pointerup", from.x + travel, lifted);
      await Promise.resolve();
      for (let left = pressed; left !== null; left = left.parentElement) {
        send("pointerleave", from.x + travel, lifted, left);
      }
      await new Promise(requestAnimationFrame);
      document.elementFromPoint(from.x, from.y)?.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          composed: true,
          detail: 1,
          clientX: from.x,
          clientY: from.y,
        }),
      );
    },
    {
      from: at,
      travel: across,
      held: heldMs,
      finger: POINTER_TOUCH,
      hearsTheMove: across !== 0 && !movesOnlyAtTheLift,
    },
  );
  await framesPassed(page);
}

/** Holds the target with a finger while the page is too busy to run any timer before it hears of the lift. */
export async function holdOnABusyPage(
  target: Locator,
  hold: BusyHold,
): Promise<void> {
  const page = target.page();
  const engine = page.context().browser()?.browserType().name();
  await (engine === "chromium"
    ? touchABusyPage(page, await centreOf(target), hold)
    : handOverAtOnce(target, hold));
}
