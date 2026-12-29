import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesWithoutBooks from "./SeriesWithoutBooks.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const CLEAR = "rgba(0, 0, 0, 0)";

async function cardOn(platform: Platform): Promise<CSSStyleDeclaration> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  await render(SeriesWithoutBooks, {
    platform,
    onRescan: vi.fn(() => Promise.resolve()),
    onShowFolder: vi.fn(),
  });
  const card = document.body.firstElementChild?.firstElementChild;
  if (card === null || card === undefined) {
    throw new Error("the empty series drew no card");
  }
  return getComputedStyle(card);
}

beforeEach(async () => {
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws Android's empty series as an outlined card on the page colour", async () => {
  const card = await cardOn("android");

  expect(card.backgroundColor).toBe(CLEAR);
  expect(card.boxShadow).toMatch(/0px 0px 0px 1px inset/);
});

test("lets an Android phone's empty series fill its card edge to edge, the outline drawn inside", async () => {
  await cardOn("android");
  const card = document.body.firstElementChild?.firstElementChild;
  const empty = page
    .getByRole("region", { name: "No books in this series" })
    .element();

  expect(empty.getBoundingClientRect().width).toBe(
    card?.getBoundingClientRect().width,
  );
});

test("draws an iPhone's empty series straight on the page, without a card", async () => {
  const card = await cardOn("ios");

  expect({
    fill: card.backgroundColor,
    line: card.borderTopWidth,
    padding: [card.paddingTop, card.paddingBottom],
  }).toEqual({ fill: CLEAR, line: "0px", padding: ["0px", "0px"] });
});

test("keeps the filled card on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const card = await cardOn("ios");

  expect(card.backgroundColor).not.toBe(CLEAR);
});

test("keeps the filled card on an Android tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);

  const card = await cardOn("android");

  expect(card.backgroundColor).not.toBe(CLEAR);
});

test("draws an Android phone's empty series with the folder glyph and muted 20px button icons", async () => {
  await cardOn("android");
  const glyph = document.querySelector("[data-icon]");
  const show = page.getByRole("button", { name: "Show the folder" }).element();
  const rescan = page
    .getByRole("button", { name: "Rescan the folder" })
    .element();
  const iconWidth = (button: Element) =>
    button.querySelector("[data-icon]")?.getBoundingClientRect().width;

  expect({
    glyph: glyph?.getAttribute("data-icon"),
    showColour: getComputedStyle(show).color,
    showIcon: iconWidth(show),
    rescanIcon: iconWidth(rescan),
  }).toEqual({
    glyph: "folder-search",
    showColour: "rgb(88, 97, 90)",
    showIcon: 20,
    rescanIcon: 20,
  });
});

test("pads an Android phone's empty series 40px above its glyph, its title 104px down the card", async () => {
  const card = await cardOn("android");
  const box = document.body.firstElementChild?.firstElementChild;
  const top = box?.getBoundingClientRect().top ?? 0;
  const glyph = document.querySelector("[data-icon]");
  const title = page
    .getByRole("heading", { name: "No books in this series" })
    .element();

  expect({
    padding: [card.paddingTop, card.paddingBottom],
    glyph: (glyph?.getBoundingClientRect().top ?? 0) - top,
    title: title.getBoundingClientRect().top - top,
  }).toEqual({ padding: ["40px", "40px"], glyph: 40, title: 104 });
});

for (const [name, platform, viewport] of [
  ["an iPad", "ios", TABLET],
  ["an Android tablet", "android", TABLET],
] as const) {
  test(`keeps 32px above and below the empty series on ${name}`, async () => {
    await page.viewport(viewport.width, viewport.height);

    const card = await cardOn(platform);

    expect([card.paddingTop, card.paddingBottom]).toEqual(["32px", "32px"]);
  });
}
