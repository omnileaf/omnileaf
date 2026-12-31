import { createRawSnippet } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { CARD_PLATE, PLATED_LIST } from "#lib/page/plates.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { ROW, SETTING_CARD } from "#lib/settings/setting-row-look.ts";

import Card from "./card.svelte";

const words = createRawSnippet(() => ({
  render: () => "<p>Omnileaf</p>",
}));

interface Drawn {
  readonly corner: string;
  readonly edge: string;
  readonly hasRing: boolean;
}

function drawnIn(classes: string): CSSStyleDeclaration {
  const box = document.createElement("div");
  box.className = classes;
  box.textContent = "Omnileaf";
  document.body.append(box);
  return getComputedStyle(box);
}

function cardOf(style: CSSStyleDeclaration): Drawn {
  return {
    corner: style.borderTopLeftRadius,
    edge: style.borderTopWidth,
    hasRing: / 0px 0px 0px 1px/.test(style.boxShadow),
  };
}

const RINGED: Drawn = { corner: "26px", edge: "0px", hasRing: true };

beforeEach(async () => {
  await page.viewport(1280, 800);
  followCorePlatform("linux");
  document.documentElement.dataset.theme = "light";
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("rings linux's card in place of its border", async () => {
  await render(Card, { role: "group", "aria-label": "Books", children: words });
  const card = page.getByRole("group", { name: "Books" }).element();

  expect(cardOf(getComputedStyle(card))).toEqual(RINGED);
});

test.each([
  ["a settings card", SETTING_CARD],
  ["a list of settings", `rounded-list ${PLATED_LIST}`],
  [
    "a plated card",
    `rounded-card border border-border bg-card linux:border-0 linux:shadow-card-rest ${CARD_PLATE}`,
  ],
])("rings %s on linux", (_, classes) => {
  expect(cardOf(drawnIn(classes))).toEqual(RINGED);
});

test("gives linux's settings rows 60px with a 10px inset above and below", () => {
  const row = drawnIn(ROW);

  expect([row.minHeight, row.paddingTop, row.paddingBottom]).toEqual([
    "60px",
    "10px",
    "10px",
  ]);
});

test("keeps the other desktops' cards bordered", () => {
  for (const platform of ["macos", "windows"] as const) {
    followCorePlatform(platform);

    expect(cardOf(drawnIn(SETTING_CARD))).toMatchObject({
      edge: "1px",
      hasRing: false,
    });
    document.body.replaceChildren();
  }
});
