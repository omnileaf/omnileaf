import { expect, test } from "vitest";

import { isInKeptItem, itemsDrawnIn } from "./drawn-items";

function holderOf(html: string): Element {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return holder;
}

test("counts a grid's items from its start through the last one drawn", () => {
  const holder = holderOf(
    `<ul><li aria-posinset="41"></li><li aria-posinset="42"></li><li aria-posinset="43"></li></ul>`,
  );

  expect(itemsDrawnIn(holder)).toBe(43);
});

test("leaves out the items kept far from the screen for the focus on them", () => {
  const holder = holderOf(
    `<ul><li aria-posinset="1"></li><li aria-posinset="2"></li><li aria-posinset="90" data-kept></li></ul>`,
  );

  expect(itemsDrawnIn(holder)).toBe(2);
});

test("tells an item kept far from the screen from one drawn on it", () => {
  const holder = holderOf(
    `<ul><li><a href="#drawn"></a></li><li data-kept><a href="#kept"></a></li></ul>`,
  );

  expect([...holder.querySelectorAll("a")].map(isInKeptItem)).toEqual([
    false,
    true,
  ]);
});

test("counts none in a holder with no grid drawn", () => {
  expect(itemsDrawnIn(holderOf("<p>No series</p>"))).toBe(0);
});
