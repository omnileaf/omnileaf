import { afterEach, expect, test } from "vitest";

import { firstRowInView, keepsTypingInView } from "./typing-in-view.ts";

const ROWS = [
  { top: 0, bottom: 30 },
  { top: 40, bottom: 60 },
  { top: 60, bottom: 110 },
];

test("starts at the first row that leaves room for everything needed", () => {
  expect(firstRowInView(ROWS, 110, 120)).toBe(0);
  expect(firstRowInView(ROWS, 110, 75)).toBe(40);
  expect(firstRowInView(ROWS, 110, 55)).toBe(60);
});

test("shows the end of what is needed when not even the last row leaves room", () => {
  expect(firstRowInView(ROWS, 150, 55)).toBe(95);
});

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const element of mounted.splice(0)) {
    element.remove();
  }
});

function row(height: number, element = document.createElement("div")) {
  element.style.cssText = `display:block;box-sizing:border-box;height:${String(height)}px;margin:0;padding:0;border:0`;
  return element;
}

function scrollerOf(height: number, ...rows: HTMLElement[]): HTMLElement {
  const scroller = document.createElement("div");
  scroller.style.cssText = `height:${String(height)}px;overflow-y:auto`;
  scroller.append(...rows);
  document.body.append(scroller);
  mounted.push(scroller);
  return scroller;
}

async function sizesSettled(): Promise<void> {
  await new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

test("follows its scroller getting lower while its field is typed in, and not otherwise", async () => {
  const [title, field, hint] = [
    row(40),
    row(50, document.createElement("input")),
    row(60),
  ];
  const scroller = scrollerOf(150, title, field, hint);
  const stop = keepsTypingInView(() => ({
    rows: [title, field],
    needed: [field],
  }))(scroller);
  await sizesSettled();

  scroller.style.height = "60px";
  await sizesSettled();
  expect(scroller.scrollTop).toBe(0);

  field.focus({ preventScroll: true });
  scroller.style.height = "58px";
  await sizesSettled();
  expect(scroller.scrollTop).toBe(40);

  scroller.style.height = "95px";
  await sizesSettled();
  expect(scroller.scrollTop).toBe(0);
  stop?.();
});
