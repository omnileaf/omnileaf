import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import { DOCKED_BAR_TOAST_ROOM, docksAtTheBottom } from "./toast-room";

const SCREEN = { width: 390, height: 844 };
const LOW_BAR = 80;
const TALL_BAR = 120;

const placed: HTMLElement[] = [];
const undocks: (() => void)[] = [];

function dock(bar: HTMLElement): () => void {
  const undock = docksAtTheBottom(bar);
  const undockBar = (): void => {
    if (typeof undock === "function") {
      undock();
    }
  };
  undocks.push(undockBar);
  return undockBar;
}

afterEach(() => {
  for (const undock of undocks.splice(0)) {
    undock();
  }
  for (const element of placed.splice(0)) {
    element.remove();
  }
  document.documentElement.style.removeProperty(DOCKED_BAR_TOAST_ROOM);
});

function barOf(height: number): HTMLElement {
  const bar = document.createElement("div");
  bar.style.cssText = `position: fixed; inset-inline: 0; bottom: 0; height: ${String(height)}px`;
  document.body.append(bar);
  placed.push(bar);
  return bar;
}

function roomGiven(): string {
  return document.documentElement.style.getPropertyValue(DOCKED_BAR_TOAST_ROOM);
}

test("gives the notices the room of the tallest bar docked at the bottom", async () => {
  await page.viewport(SCREEN.width, SCREEN.height);

  dock(barOf(LOW_BAR));
  dock(barOf(TALL_BAR));

  expect(roomGiven()).toBe(`${String(TALL_BAR)}px`);
});

test("gives the room of the bar still docked once the taller one goes", async () => {
  await page.viewport(SCREEN.width, SCREEN.height);
  dock(barOf(LOW_BAR));
  const undock = dock(barOf(TALL_BAR));

  undock();

  expect(roomGiven()).toBe(`${String(LOW_BAR)}px`);
});

test("takes the room back once no bar is docked", async () => {
  await page.viewport(SCREEN.width, SCREEN.height);
  const undock = dock(barOf(LOW_BAR));

  undock();

  expect(roomGiven()).toBe("");
});

test("gives no room for a docked bar that is hidden", async () => {
  await page.viewport(SCREEN.width, SCREEN.height);
  const bar = barOf(LOW_BAR);
  bar.style.display = "none";

  dock(bar);

  expect(roomGiven()).toBe("0px");
});
