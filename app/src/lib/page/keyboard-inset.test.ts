import { afterEach, expect, test, vi } from "vitest";

import { followKeyboard, whenKeyboardOpens } from "./keyboard-inset";

class FakeViewport extends EventTarget {
  height: number;
  offsetTop = 0;

  constructor(height: number) {
    super();
    this.height = height;
  }

  moveTo(height: number, offsetTop: number): void {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event("resize"));
  }
}

const root = document.documentElement;

function inset(): string {
  return root.style.getPropertyValue("--keyboard-inset");
}

afterEach(() => {
  root.style.removeProperty("--keyboard-inset");
});

test("names what the keyboard covers below the visual viewport, and forgets it once stopped", () => {
  const layoutHeight = root.clientHeight;
  const viewport = new FakeViewport(layoutHeight);
  const stop = followKeyboard(viewport, root);
  const seen = [inset()];

  viewport.moveTo(layoutHeight - 336, 0);
  seen.push(inset());
  viewport.moveTo(layoutHeight - 336, 336);
  seen.push(inset());
  stop();
  seen.push(inset());

  expect(seen).toEqual(["0px", "336px", "0px", ""]);
});

test("leaves the inset alone while the keyboard stays where it was", () => {
  const viewport = new FakeViewport(root.clientHeight - 336);
  const stop = followKeyboard(viewport, root);
  const write = vi.spyOn(root.style, "setProperty");

  viewport.moveTo(root.clientHeight - 336, 0);
  viewport.dispatchEvent(new Event("scroll"));
  stop();

  expect(write).not.toHaveBeenCalled();
  write.mockRestore();
});

async function attributesSettled(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

test("places once as Android reports the keyboard shown and again once the page has shortened", async () => {
  const place = vi.fn();
  const stop = whenKeyboardOpens(root, place);

  root.toggleAttribute("data-keyboard-shown", true);
  await attributesSettled();
  window.dispatchEvent(new Event("resize"));
  window.dispatchEvent(new Event("resize"));
  stop();
  root.toggleAttribute("data-keyboard-shown", false);

  expect(place).toHaveBeenCalledTimes(2);
});

test("leaves the page alone while no keyboard shows and after it closes", async () => {
  const place = vi.fn();
  const stop = whenKeyboardOpens(root, place);

  window.dispatchEvent(new Event("resize"));
  root.toggleAttribute("data-keyboard-shown", true);
  await attributesSettled();
  root.toggleAttribute("data-keyboard-shown", false);
  await attributesSettled();
  window.dispatchEvent(new Event("resize"));
  stop();

  expect(place).toHaveBeenCalledTimes(1);
});
