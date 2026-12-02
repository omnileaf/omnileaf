import { expect, test } from "vitest";

import { pageWideHasProblems } from "./page-wide-has.ts";

const REASON =
  "restyles the whole page on every element added or removed under it; mark the page from the code that knows the state instead";
const STYLES = "src/app.css";
const COMPONENT = "src/lib/Bar.svelte";
const LOOK = "src/lib/look.ts";

test("names a variant that styles everything under a main holding a hero bar", () => {
  expect(
    pageWideHasProblems(
      `@custom-variant over-hero (&:where(main:has(header[data-hero-bar]) *));`,
      STYLES,
    ),
  ).toEqual([`main:has(header[data-hero-bar]) * ${REASON}`]);
});

test("names a :root, html or body :has() followed by a descendant", () => {
  expect(
    pageWideHasProblems(
      `:root:has(main [data-picking-bar]) nav {
  display: none;
}
html:has(dialog[open]) p,
body.dark:has(> .sheet) .row {
  color: red;
}`,
      STYLES,
    ),
  ).toEqual([
    `:root:has(main [data-picking-bar]) nav ${REASON}`,
    `html:has(dialog[open]) p ${REASON}`,
    `body.dark:has(> .sheet) .row ${REASON}`,
  ]);
});

test("names a page element picked from an :is() list", () => {
  expect(
    pageWideHasProblems(`:is(main, body):has(.x) * { color: red; }`, STYLES),
  ).toEqual([`:is(main, body):has(.x) * ${REASON}`]);
});

test("names a page-wide :has() wrapped in :where() with the descendant outside it", () => {
  expect(
    pageWideHasProblems(`:where(:root:has(.x)) * { color: red; }`, STYLES),
  ).toEqual([`:where(:root:has(.x)) * ${REASON}`]);
});

test("names a nested rule that adds :has() to a page element", () => {
  expect(
    pageWideHasProblems(
      `main {
  &:has(.x) * {
    color: red;
  }
}`,
      STYLES,
    ),
  ).toEqual([`:is(main):has(.x) * ${REASON}`]);
});

test("names a nested rule that styles what is under a page-wide :has()", () => {
  expect(
    pageWideHasProblems(
      `main:has(.x) {
  color: blue;
  & * {
    color: red;
  }
}`,
      STYLES,
    ),
  ).toEqual([`:is(main:has(.x)) * ${REASON}`]);
});

test("passes a class, an id or a value named like a page element", () => {
  expect(
    pageWideHasProblems(
      `.main:has(.x) span,
#body:has(.x) span,
[data-region="main"]:has(.x) span {
  color: red;
}`,
      STYLES,
    ),
  ).toEqual([]);
});

test("passes a :has() that styles only the page element itself", () => {
  expect(
    pageWideHasProblems(
      `[data-platform="windows"] body:has(nav ~ main) {
  @variant desktop-shell {
    background-color: transparent;
  }
}
main:has([data-page-toolbar]):where(.shell) {
  scroll-padding-top: 3rem;
}`,
      STYLES,
    ),
  ).toEqual([]);
});

test("passes a :has() scoped to an element's own children", () => {
  expect(
    pageWideHasProblems(
      `@custom-variant status-empty (&:has(> [role="status"]:empty));
.menu:has([role="menuitem"] > svg) .item {
  padding: 0;
}
.domain:has(.x) span {
  color: red;
}`,
      STYLES,
    ),
  ).toEqual([]);
});

test("passes a page marked by an attribute", () => {
  expect(
    pageWideHasProblems(
      `@custom-variant over-hero (&:where(main[data-holds-hero-bar] *));`,
      STYLES,
    ),
  ).toEqual([]);
});

test("names a class's arbitrary variant that styles it under a page-wide :has()", () => {
  expect(
    pageWideHasProblems(
      `<div class="flex [main:has(.x)_&]:hidden"></div>`,
      COMPONENT,
    ),
  ).toEqual([`main:has(.x) & ${REASON}`]);
});

test("names an arbitrary variant behind other variants in a look's class string", () => {
  expect(
    pageWideHasProblems(
      `export const LOOK = "max-medium:[:root:has([data-x])_&]:block";`,
      LOOK,
    ),
  ).toEqual([`:root:has([data-x]) & ${REASON}`]);
});

test("passes arbitrary variants whose :has() stays inside a menu or the element itself", () => {
  expect(
    pageWideHasProblems(
      `const item = "max-medium:[&:has(+[role=separator])]:rounded-b-md";
const icon = "max-medium:[[role=menu]:has([role=menuitem]>svg:first-child)_&:not(:has(>svg:first-child))]:ps-md";`,
      LOOK,
    ),
  ).toEqual([]);
});
