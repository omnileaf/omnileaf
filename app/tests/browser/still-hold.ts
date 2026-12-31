import type { Locator, Page } from "@playwright/test";

import { boxOf } from "./fixtures.ts";

export type HeldWith = "pen" | "finger";

/** Longer than Bits UI waits to open a menu from a held press. */
const HELD_MS = 1_000;

/** WebKitGTK sends no contextmenu event for a held finger, and Windows sends it only as the finger lifts. */
export async function dropNativeContextMenus(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener(
      "contextmenu",
      (event) => {
        if (event.isTrusted) {
          event.stopImmediatePropagation();
          event.preventDefault();
        }
      },
      { capture: true },
    );
  });
}

/** Presses for real through the browser's own input, holds without moving and lifts. */
export async function holdStill(
  target: Locator,
  heldWith: HeldWith,
): Promise<void> {
  const page = target.page();
  const box = await boxOf(target);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const session = await page.context().newCDPSession(page);
  if (heldWith === "finger") {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [at],
    });
    await page.waitForTimeout(HELD_MS);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } else {
    const pen = {
      ...at,
      button: "left",
      clickCount: 1,
      pointerType: "pen",
    } as const;
    await session.send("Input.dispatchMouseEvent", {
      ...pen,
      type: "mousePressed",
      buttons: 1,
    });
    await page.waitForTimeout(HELD_MS);
    await session.send("Input.dispatchMouseEvent", {
      ...pen,
      type: "mouseReleased",
    });
  }
  await session.detach();
}
