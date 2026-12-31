import { afterEach, expect, test } from "vitest";

import {
  holdScrollPlace,
  holdScrollTop,
  letGoOfScroll,
  placeAmongRows,
  placeOf,
} from "./hold-scroll";

const SERIES = "/series/x";
const SCREEN_HEIGHT_PX = 300;
const LINK_HEIGHT_PX = 40;
const GAP_PX = 1000;
const LOWER_LINK_TOP = LINK_HEIGHT_PX + GAP_PX;
const SHOWN_LOWER_LINK_AT = 900;
const SHOWN_SCALE = 0.5;
const SCROLLED_ELSEWHERE_TO = 500;

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
  document.body.replaceChildren();
});

function linkTo(text: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = SERIES;
  link.textContent = text;
  link.style.display = "block";
  link.style.height = `${String(LINK_HEIGHT_PX)}px`;
  return link;
}

function gap(): HTMLElement {
  const spacer = document.createElement("div");
  spacer.style.height = `${String(GAP_PX)}px`;
  return spacer;
}

function screenShowingSeriesTwice(): {
  screen: HTMLElement;
  lower: HTMLAnchorElement;
  upperGap: HTMLElement;
} {
  const screen = document.createElement("main");
  const lower = linkTo("far down");
  const upperGap = gap();
  screen.style.height = `${String(SCREEN_HEIGHT_PX)}px`;
  screen.style.overflowY = "scroll";
  screen.append(linkTo("near the top"), upperGap, lower, gap());
  document.body.append(screen);
  return { screen, lower, upperGap };
}

async function framesDrawn(): Promise<void> {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
}

function linkTopWithin(screen: HTMLElement, link: Element): number {
  return link.getBoundingClientRect().top - screen.getBoundingClientRect().top;
}

test("brings back the link nearest where it was left when the screen shows the same link twice", () => {
  const { screen, lower } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  screen.scrollTop = 0;

  stops.push(holdScrollPlace(screen, left));

  expect(left.anchor?.offset).toBe(LOWER_LINK_TOP - SHOWN_LOWER_LINK_AT);
  expect(linkTopWithin(screen, lower)).toBe(left.anchor?.offset);
});

test("brings the link back to where it was left while the screen is shown scaled down", () => {
  const { screen, lower } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  screen.scrollTop = 0;
  screen.style.transform = `scale(${String(SHOWN_SCALE)})`;

  stops.push(holdScrollPlace(screen, left));

  expect(screen.scrollTop).toBe(SHOWN_LOWER_LINK_AT);
  expect(linkTopWithin(screen, lower)).toBeCloseTo(
    (LOWER_LINK_TOP - SHOWN_LOWER_LINK_AT) * SHOWN_SCALE,
  );
});

test("brings the link back to where it was left while the screen grows into place", () => {
  const { screen } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  screen.scrollTop = 0;
  screen
    .animate([{ scale: SHOWN_SCALE }, { scale: 1 }], { duration: 1000 })
    .pause();

  stops.push(holdScrollPlace(screen, left));

  expect(screen.scrollTop).toBe(SHOWN_LOWER_LINK_AT);
});

test("remembers a screen left while shown scaled down at its unscaled place", () => {
  const { screen } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  screen.style.transform = `scale(${String(SHOWN_SCALE)})`;

  const left = placeOf(screen, undefined);

  expect(left.anchor?.offset).toBeCloseTo(LOWER_LINK_TOP - SHOWN_LOWER_LINK_AT);
});

test("brings the place back once content that shrank past it grows again", async () => {
  const { screen, upperGap } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  stops.push(holdScrollPlace(screen, left));
  await framesDrawn();

  upperGap.style.height = "0px";
  await framesDrawn();
  upperGap.style.height = `${String(GAP_PX)}px`;
  await framesDrawn();

  expect(screen.scrollTop).toBe(SHOWN_LOWER_LINK_AT);
});

test("brings the place back inside a wrapper that draws no box", async () => {
  const { screen, upperGap } = screenShowingSeriesTwice();
  const wrapper = document.createElement("div");
  wrapper.dataset.pageWrapper = "";
  wrapper.style.display = "contents";
  wrapper.append(...screen.childNodes);
  screen.append(wrapper);
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  stops.push(holdScrollPlace(screen, left));
  await framesDrawn();

  upperGap.style.height = "0px";
  await framesDrawn();
  upperGap.style.height = `${String(GAP_PX)}px`;
  await framesDrawn();

  expect(screen.scrollTop).toBe(SHOWN_LOWER_LINK_AT);
});

test("brings the place back when content shrinks past it and grows again in one go", async () => {
  const { screen, upperGap, lower } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  stops.push(holdScrollPlace(screen, left));
  await framesDrawn();

  upperGap.remove();
  const clampedTo = screen.scrollTop;
  lower.before(gap());
  await framesDrawn();

  expect(clampedTo).toBeLessThan(SHOWN_LOWER_LINK_AT);
  expect(screen.scrollTop).toBe(SHOWN_LOWER_LINK_AT);
});

test("keeps the link where it was left when what is above it moves below it, the content keeping its height", async () => {
  const screen = document.createElement("main");
  const list = document.createElement("div");
  const above = linkTo("above");
  const left = linkTo("left");
  screen.style.height = `${String(SCREEN_HEIGHT_PX)}px`;
  screen.style.overflowY = "scroll";
  left.href = "/series/left";
  list.append(gap(), above, left, gap());
  screen.append(list);
  document.body.append(screen);
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const place = placeOf(screen, new URL(left.href));
  stops.push(holdScrollPlace(screen, place));
  await framesDrawn();

  list.append(above);
  await framesDrawn();

  expect(linkTopWithin(screen, left)).toBe(place.anchor?.offset);
});

test("leaves a scroll made with no touch, wheel or key alone while the content grows", async () => {
  const { screen } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  stops.push(holdScrollPlace(screen, left));
  await framesDrawn();

  screen.append(gap());
  screen.scrollTop = SCROLLED_ELSEWHERE_TO;
  await framesDrawn();

  expect(screen.scrollTop).toBe(SCROLLED_ELSEWHERE_TO);
});

test("goes back to the saved scroll position when no link shows the saved address", () => {
  const { screen } = screenShowingSeriesTwice();
  const left = { top: 500, anchor: { href: "/series/gone", offset: 20 } };

  stops.push(holdScrollPlace(screen, left));

  expect(screen.scrollTop).toBe(left.top);
});

test("brings back the link left, not the same link in an inert part of the screen nearer where it was", () => {
  const { screen, lower } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const left = placeOf(screen, undefined);
  const inert = document.createElement("div");
  inert.inert = true;
  inert.style.position = "absolute";
  inert.style.top = `${String(LOWER_LINK_TOP + GAP_PX / 4)}px`;
  inert.append(linkTo("beside"));
  screen.style.position = "relative";
  screen.append(inert);
  screen.scrollTop = 0;

  stops.push(holdScrollPlace(screen, { ...left, top: left.top + GAP_PX / 4 }));

  expect(linkTopWithin(screen, lower)).toBe(left.anchor?.offset);
});

test("reaches the current target when content becomes tall enough to scroll again", async () => {
  const { screen, upperGap } = screenShowingSeriesTwice();
  let target = { top: 0, isFinal: false };
  upperGap.style.height = "0px";
  stops.push(holdScrollTop(screen, () => target));

  target = { top: SCROLLED_ELSEWHERE_TO, isFinal: true };
  upperGap.style.height = `${String(GAP_PX)}px`;

  await expect.poll(() => screen.scrollTop).toBe(SCROLLED_ELSEWHERE_TO);
});

function screenWithNextBookAbove(): {
  screen: HTMLElement;
  nextBook: HTMLAnchorElement;
  row: HTMLAnchorElement;
  rows: HTMLElement;
} {
  const screen = document.createElement("main");
  const nextBook = linkTo("whichever is next");
  const row = linkTo("the book");
  const rows = document.createElement("div");
  screen.style.height = `${String(SCREEN_HEIGHT_PX)}px`;
  screen.style.overflowY = "scroll";
  rows.dataset.placeRows = "";
  rows.append(row, gap());
  screen.append(nextBook, rows);
  document.body.append(screen);
  return { screen, nextBook, row, rows };
}

test("holds a book's row where it was left once the link to the next book above it goes", async () => {
  const { screen, nextBook, row } = screenWithNextBookAbove();
  const left = placeAmongRows(screen, new URL(row.href));
  screen.scrollTop = 0;
  const wasAt = linkTopWithin(screen, row);
  screen.prepend(gap());
  screen.scrollTop = GAP_PX;
  const place = placeAmongRows(screen, new URL(row.href));
  stops.push(holdScrollPlace(screen, place));

  nextBook.remove();
  await framesDrawn();

  expect(left.anchor?.isRow).toBe(true);
  expect(linkTopWithin(screen, row)).toBe(wasAt);
});

test("goes by the scroll position alone when no row was in view", () => {
  const { screen, rows } = screenWithNextBookAbove();
  rows.removeAttribute("data-place-rows");

  expect(placeAmongRows(screen, undefined)).toEqual({
    top: 0,
    anchor: undefined,
  });
});

test("moves a screen no more once something else takes its scroll position", async () => {
  const { screen, lower, upperGap } = screenShowingSeriesTwice();
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const place = placeOf(screen, new URL(lower.href), lower);
  stops.push(holdScrollPlace(screen, place));
  await framesDrawn();

  letGoOfScroll(screen);
  screen.scrollTop = SCROLLED_ELSEWHERE_TO;
  upperGap.style.height = `${String(GAP_PX * 2)}px`;
  await framesDrawn();

  expect(screen.scrollTop).toBe(SCROLLED_ELSEWHERE_TO);
});

test("keeps the link where it was left as soon as a list above it is given another size", async () => {
  const { screen, lower, upperGap } = screenShowingSeriesTwice();
  upperGap.className = "virtual-rows";
  screen.scrollTop = SHOWN_LOWER_LINK_AT;
  const place = placeOf(screen, new URL(lower.href));
  stops.push(holdScrollPlace(screen, place));
  await framesDrawn();

  upperGap.style.height = `${String(GAP_PX + LINK_HEIGHT_PX)}px`;
  await Promise.resolve();

  expect(linkTopWithin(screen, lower)).toBe(place.anchor?.offset);
});
