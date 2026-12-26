import { afterEach, expect, test } from "vitest";

import { leavesTooLittle } from "./notice-reach";

const LIST_PX = 300;
const CLEAR_PX = 80;

afterEach(() => {
  document.body.replaceChildren();
});

function listOf(...parts: readonly HTMLElement[]): HTMLElement {
  const list = document.createElement("div");
  list.style.cssText = `block-size: ${String(LIST_PX)}px; overflow-y: auto; border-block-start: 1px solid`;
  list.append(...parts);
  document.body.append(list);
  return list;
}

function part(tag: "button" | "p", height: number): HTMLElement {
  const element = document.createElement(tag);
  element.style.cssText = `display: block; margin: 0; block-size: ${String(height)}px`;
  element.textContent = "Sample";
  return element;
}

function line(height: number): HTMLElement {
  const words = part("p", 2 * height);
  words.style.font = `${String(height)}px / 1 sans-serif`;
  const [text] = words.childNodes;
  if (text === undefined) {
    throw new Error("the line has no words");
  }
  const range = document.createRange();
  range.selectNodeContents(text);
  document.body.append(words);
  const drawn = range.getBoundingClientRect().height;
  words.remove();
  words.style.fontSize = `${String((height * height) / drawn)}px`;
  return words;
}

test.each([
  { list: "words alone", parts: [part("p", 200)], isCut: false },
  {
    list: "words with a line taller than the clear part",
    parts: [part("p", 24), line(CLEAR_PX + 10)],
    isCut: true,
  },
  {
    list: "words with a line as tall as fits the clear part",
    parts: [part("p", 24), line(CLEAR_PX - 10)],
    isCut: false,
  },
  {
    list: "a control that ends in the clear part",
    parts: [part("p", 24), part("button", 56)],
    isCut: false,
  },
  {
    list: "a control that ends past the clear part",
    parts: [part("p", 25), part("button", 56)],
    isCut: true,
  },
  {
    list: "a control taller than the clear part",
    parts: [part("p", 100), part("button", 81)],
    isCut: true,
  },
  {
    list: "words with a control only after the clear part",
    parts: [part("p", 80), part("button", 56)],
    isCut: false,
  },
])(
  "tells whether a notice leaves too little of a list of $list",
  ({ parts, isCut }) => {
    expect(leavesTooLittle(listOf(...parts), CLEAR_PX)).toBe(isCut);
  },
);

test("tells the same of a list however far it is scrolled", () => {
  const list = listOf(part("p", 25), part("button", 56), part("p", 600));
  list.scrollTop = 200;

  expect(leavesTooLittle(list, CLEAR_PX)).toBe(true);
});

test.each([0, -1])(
  "calls a list of words alone with %s pixels clear too little",
  (clear) => {
    expect(leavesTooLittle(listOf(part("p", 200)), clear)).toBe(true);
  },
);
