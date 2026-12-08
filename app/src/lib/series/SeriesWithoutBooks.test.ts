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

test("keeps the filled card on an iPhone", async () => {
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
