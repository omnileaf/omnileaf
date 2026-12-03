import { expect, test } from "vitest";

import { TabScroll } from "./tab-scroll";

const LANDING = { top: 180, room: 560, pageHeight: 2000, isEmpty: false };

test("gives back where each tab was left, whichever was left last", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);
  scroll.remember("comics", 120);

  expect([scroll.recall("manga"), scroll.recall("comics")]).toEqual([640, 120]);
});

test("starts a tab nobody scrolled at the top", () => {
  expect(new TabScroll().recall("manga")).toBe(0);
});

test("forgets every tab's place at once", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);

  scroll.forgetAll();

  expect(scroll.recall("manga")).toBe(0);
});

test("lands a tab left at its place that far below the covers' top", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);

  expect(scroll.landing("manga", LANDING).top).toBe(820);
});

test("lands a tab nobody scrolled at the very top, above the covers", () => {
  expect(new TabScroll().landing("manga", LANDING).top).toBe(0);
});

test("clamps a saved place to the bottom when the page has shrunk", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);

  expect(scroll.landing("manga", { ...LANDING, pageHeight: 840 })).toEqual({
    top: 280,
    reachesSavedPlace: false,
  });
});

test("lands short and empty pages at the very top", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);

  expect(scroll.landing("manga", { ...LANDING, pageHeight: 400 }).top).toBe(0);
  expect(scroll.landing("manga", { ...LANDING, isEmpty: true }).top).toBe(0);
});

test("aims for the kept place before there is a page to measure", () => {
  const scroll = new TabScroll();
  scroll.remember("manga", 640);

  expect(
    scroll.landing("manga", { ...LANDING, pageHeight: undefined }).top,
  ).toBe(820);
});
