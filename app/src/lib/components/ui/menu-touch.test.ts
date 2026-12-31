import { afterEach, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";

import { MenuTouch } from "./menu-touch";

const MIDDLE = 20;

afterEach(() => {
  document.body.replaceChildren();
});

async function tapWithAFinger(): Promise<void> {
  const frame = window.frameElement?.getBoundingClientRect();
  await cdp().send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: (frame?.left ?? 0) + MIDDLE, y: (frame?.top ?? 0) + MIDDLE },
    ],
  });
  await cdp().send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

function openMenu(): MenuTouch {
  const menu = document.createElement("div");
  document.body.append(menu);
  const touch = new MenuTouch();
  onTestFinished(touch.watches(menu));
  return touch;
}

test("tells a finger from a mouse and a key, by whichever came last", async () => {
  const touch = openMenu();
  expect(touch.isLast).toBe(false);

  await tapWithAFinger();
  expect(touch.isLast).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(touch.isLast).toBe(false);

  await tapWithAFinger();
  await page.elementLocator(document.body).click();
  expect(touch.isLast).toBe(false);
});

test("still knows of the finger once the shield behind a menu passes its press on as a mouse's", async () => {
  const touch = openMenu();
  await tapWithAFinger();

  document.body.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }),
  );

  expect(touch.isLast).toBe(true);
});
