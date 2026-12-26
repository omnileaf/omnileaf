import { afterEach, expect, test } from "vitest";

import { cutsFirstControl } from "./notice-reach";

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

test.each([
  { list: "words alone", parts: [part("p", 200)], isCut: false },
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
])("tells whether a notice cuts a list of $list", ({ parts, isCut }) => {
  expect(cutsFirstControl(listOf(...parts), CLEAR_PX)).toBe(isCut);
});

test("tells the same of a list however far it is scrolled", () => {
  const list = listOf(part("p", 25), part("button", 56), part("p", 600));
  list.scrollTop = 200;

  expect(cutsFirstControl(list, CLEAR_PX)).toBe(true);
});
