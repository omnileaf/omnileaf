import { expect, test } from "vitest";

import { pagePartHoldersOf, pagePartsOf } from "./page-parts.ts";

function screenOf(markup: string): Element {
  const screen = document.createElement("main");
  screen.innerHTML = markup;
  return screen;
}

function idsOf(elements: readonly Element[]): string[] {
  return elements.map(({ id }) => id);
}

test("lists a screen's own children and nothing inside them", () => {
  const screen = screenOf(
    '<div id="head"></div><div id="covers"><p id="cover"></p></div>',
  );

  expect(idsOf(pagePartsOf(screen))).toEqual(["head", "covers"]);
});

test("looks through the wrappers around a page", () => {
  const screen = screenOf(
    '<div id="outer" data-page-wrapper><div id="inner" data-page-wrapper><div id="head"></div><div id="covers"></div></div><aside id="panel"></aside></div>',
  );

  expect(idsOf(pagePartsOf(screen))).toEqual([
    "outer",
    "inner",
    "head",
    "covers",
    "panel",
  ]);
  expect(idsOf(pagePartHoldersOf(screen).slice(1))).toEqual(["outer", "inner"]);
});
