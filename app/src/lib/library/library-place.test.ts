import { expect, test } from "vitest";

import { keptTop, resizedTop } from "./library-place";

const VIEW = { view: { top: 100, bottom: 900 } };

test("keeps a row that stays as tall exactly where it was, even past the bottom", () => {
  expect(keptTop({ ...VIEW, top: 340, height: 200 }, 200)).toBe(340);
  expect(keptTop({ ...VIEW, top: 60, height: 200 }, 200)).toBe(60);
  expect(keptTop({ ...VIEW, top: 850, height: 200 }, 200)).toBe(850);
});

test("hides as much of a row under the bars as was hidden before it changed size", () => {
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 100)).toBe(75);
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 400)).toBe(0);
});

test("lifts a row grown past the bottom of the view back into it, never above the top", () => {
  expect(keptTop({ ...VIEW, top: 700, height: 200 }, 300)).toBe(600);
  expect(keptTop({ ...VIEW, top: 700, height: 200 }, 1000)).toBe(100);
});

test("keeps a row clear of bars grown taller since, and as far under them as before", () => {
  expect(keptTop({ ...VIEW, top: 108, height: 200 }, 200, 142)).toBe(142);
  expect(keptTop({ ...VIEW, top: 340, height: 200 }, 200, 142)).toBe(340);
  expect(keptTop({ ...VIEW, top: 50, height: 200 }, 200, 142)).toBe(92);
});

const NARROWER = { top: 60, bottom: 400 };

test("keeps the first row first at another size, as far under the bars for its height as before", () => {
  const row = { ...VIEW, top: 150, height: 200 };

  expect(resizedTop(row, 100, NARROWER)).toBe(85);
  expect(resizedTop({ ...row, top: 315 }, 100, NARROWER)).toBe(160);
  expect(resizedTop({ ...row, top: 50 }, 100, NARROWER)).toBe(35);
});

test("keeps a focused row where it was at another size, and all of it in view", () => {
  const row = { ...VIEW, top: 250, height: 200, isFocused: true };

  expect(resizedTop(row, 100, NARROWER)).toBe(210);
  expect(resizedTop({ ...row, top: 700 }, 100, NARROWER)).toBe(300);
  expect(resizedTop({ ...row, top: 700 }, 500, NARROWER)).toBe(60);
});
