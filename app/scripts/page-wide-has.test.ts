import { expect, test } from "vitest";

import { pageWideHasProblems } from "./page-wide-has.ts";

const REASON =
  "restyles the whole page on every element added or removed under it; mark the page from the code that knows the state instead";

test("names a variant that styles everything under a main holding a hero bar", () => {
  expect(
    pageWideHasProblems(
      `@custom-variant over-hero (&:where(main:has(header[data-hero-bar]) *));`,
    ),
  ).toEqual([`main:has(header[data-hero-bar]) * ${REASON}`]);
});

test("names a :root, html or body :has() followed by a descendant", () => {
  expect(
    pageWideHasProblems(`:root:has(main [data-picking-bar]) nav {
  display: none;
}
html:has(dialog[open]) p,
body.dark:has(> .sheet) .row {
  color: red;
}`),
  ).toEqual([
    `:root:has(main [data-picking-bar]) nav ${REASON}`,
    `html:has(dialog[open]) p ${REASON}`,
    `body.dark:has(> .sheet) .row ${REASON}`,
  ]);
});

test("passes a :has() that styles only the page element itself", () => {
  expect(
    pageWideHasProblems(`[data-platform="windows"] body:has(nav ~ main) {
  background-color: transparent;
}
main:has([data-page-toolbar]):where(.shell) {
  scroll-padding-top: 3rem;
}`),
  ).toEqual([]);
});

test("passes a :has() scoped to an element's own children", () => {
  expect(
    pageWideHasProblems(`@custom-variant status-empty (&:has(> [role="status"]:empty));
.menu:has([role="menuitem"] > svg) .item {
  padding: 0;
}
.domain:has(.x) span {
  color: red;
}`),
  ).toEqual([]);
});

test("passes a page marked by an attribute", () => {
  expect(
    pageWideHasProblems(
      `@custom-variant over-hero (&:where(main[data-holds-hero-bar] *));`,
    ),
  ).toEqual([]);
});
