import { afterEach, beforeEach, expect, test } from "vitest";

import { TouchSlide } from "./touch-slide.ts";

let slider: HTMLDivElement;
let value: number;
let slide: TouchSlide;
let stop: (() => void) | undefined;

beforeEach(() => {
  slider = document.createElement("div");
  document.body.append(slider);
  value = 0;
  slide = new TouchSlide((asked) => {
    value = asked;
  });
  stop = slide.follow(slider) ?? undefined;
});

afterEach(() => {
  stop?.();
  slider.remove();
});

function pointer(type: string, pointerType: string): void {
  slider.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 7,
      pointerType,
      isPrimary: true,
    }),
  );
}

function touch(type: "touchstart" | "touchend"): void {
  slider.dispatchEvent(new Event(type, { bubbles: true }));
}

test("refuses a touch that no pointer came before until it lifts", () => {
  touch("touchstart");
  slide.ask(40);
  expect(value).toBe(0);

  touch("touchend");
  slide.ask(50);
  expect(value).toBe(50);
});

test("takes a stylus at once, whose touch comes after its pointer", () => {
  pointer("pointerdown", "pen");
  touch("touchstart");
  slide.ask(40);

  expect(value).toBe(40);
});

test("takes a finger's tap when it lifts", () => {
  pointer("pointerdown", "touch");
  touch("touchstart");
  slide.ask(40);
  expect(value).toBe(0);

  pointer("pointerup", "touch");

  expect(value).toBe(40);
});

test("refuses a later touch without a pointer after a mouse was used", () => {
  pointer("pointerdown", "mouse");
  pointer("pointerup", "mouse");
  touch("touchstart");
  slide.ask(40);

  expect(value).toBe(0);
});

test("refuses a finger that lands while the sheet around it moves, and takes the next one", () => {
  const sheet = document.createElement("div");
  sheet.setAttribute("role", "dialog");
  document.body.append(sheet);
  sheet.append(slider);
  const move = sheet.animate([{ translate: "0 9px" }, { translate: "0" }], 1e6);
  pointer("pointerdown", "touch");
  slide.ask(40);
  move.finish();
  pointer("pointerup", "touch");
  expect(value).toBe(0);

  pointer("pointerdown", "touch");
  slide.ask(50);
  pointer("pointerup", "touch");

  expect(value).toBe(50);
  sheet.remove();
});
