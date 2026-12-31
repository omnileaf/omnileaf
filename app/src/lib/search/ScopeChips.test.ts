import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import { wordsBoxOf } from "../../../tests/components/words-box";

import { followCorePlatform } from "#lib/page/platform.ts";

import ScopeChips from "./ScopeChips.svelte";

const PHONE = { width: 390, height: 800 } as const;
const NARROW_PHONE = { width: 260, height: 800 } as const;
const TABLET = { width: 1024, height: 800 } as const;
const LARGEST_TEXT_PHONE = { width: 360, height: 800 } as const;

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function scopeChipsOn(
  platform: "ios" | "android",
  size: { width: number; height: number },
) {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(ScopeChips, { scope: "manga", onNarrow: () => undefined });
}

function chip(name: string): HTMLElement {
  const element = page
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error(`no chip called ${name}`);
  }
  return element;
}

test("draws the scopes as 28 point capsules on the control fill on an iPhone", async () => {
  await scopeChipsOn("ios", PHONE);

  const idle = chip("Everything");
  const style = getComputedStyle(idle);

  expect({
    isCapsule:
      Number.parseFloat(style.borderTopLeftRadius) >=
      idle.getBoundingClientRect().height / 2,
    hasNoBorder: style.borderTopWidth === "0px",
    height: idle.getBoundingClientRect().height,
    fill: style.backgroundColor,
  }).toEqual({
    isCapsule: true,
    hasNoBorder: true,
    height: 28,
    fill: resolvedColour("--color-native-button-outline", "backgroundColor"),
  });
});

test("raises the narrowed scope onto the accent-soft fill in semibold on an iPhone", async () => {
  await scopeChipsOn("ios", PHONE);

  const style = getComputedStyle(chip("Manga"));

  expect({ fill: style.backgroundColor, weight: style.fontWeight }).toEqual({
    fill: resolvedColour("--color-native-accent-soft", "backgroundColor"),
    weight: "590",
  });
});

test("keeps the scopes on one line that scrolls sideways when they do not fit on an iPhone", async () => {
  await scopeChipsOn("ios", NARROW_PHONE);

  const group = page.getByRole("group", { name: "Search in" }).element();
  const tops = ["Everything", "Manga", "Books"].map(
    (name) => chip(name).getBoundingClientRect().top,
  );

  expect(new Set(tops).size).toBe(1);
  expect(getComputedStyle(group).overflowX).toBe("auto");
  expect(group.scrollWidth).toBeGreaterThan(group.clientWidth);
});

test("draws the scopes on an iPad as borderless capsules too", async () => {
  await scopeChipsOn("ios", TABLET);

  expect(getComputedStyle(chip("Everything")).borderTopWidth).toBe("0px");
});

test("draws an Android phone's scope outline inside the chip, 16px either side of its name", async () => {
  await scopeChipsOn("android", PHONE);
  const idle = chip("Everything");
  const box = idle.getBoundingClientRect();
  const words = wordsBoxOf(idle);

  expect([
    Math.round(words.left - box.left),
    Math.round(box.right - words.right),
  ]).toEqual([16, 16]);
  expect(getComputedStyle(idle).boxShadow).toContain(
    resolvedColour("--native-color-button-outline-edge", "color"),
  );
});

test.each([
  ["8px apart on an Android tablet", "android", 8],
  ["6px apart on an iPad", "ios", 6],
] as const)("sets the scopes %s", async (_, platform, gap) => {
  await scopeChipsOn(platform, TABLET);

  expect(
    chip("Manga").getBoundingClientRect().left -
      chip("Everything").getBoundingClientRect().right,
  ).toBeCloseTo(gap, 1);
});

test("scrolls the chosen scope into view at the largest text on a 360 point iPhone, and again as it changes", async () => {
  await page.viewport(LARGEST_TEXT_PHONE.width, LARGEST_TEXT_PHONE.height);
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.setProperty("--text-scale", "2");
  followCorePlatform("ios");
  const screen = await render(ScopeChips, {
    scope: "book",
    onNarrow: () => undefined,
  });
  const group = page.getByRole("group", { name: "Search in" }).element();

  const isInView = (name: string): boolean => {
    const row = group.getBoundingClientRect();
    const box = chip(name).getBoundingClientRect();
    return box.left >= row.left - 1 && box.right <= row.right + 1;
  };

  expect(group.scrollWidth).toBeGreaterThan(group.clientWidth);
  await expect.poll(() => isInView("Books")).toBe(true);

  await screen.rerender({ scope: "everything" });

  await expect.poll(() => isInView("Everything")).toBe(true);
});

test("outlines linux's idle scope like a field and leaves the chosen one on the muted fill", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  await render(ScopeChips, { scope: "manga", onNarrow: () => undefined });

  expect([
    getComputedStyle(chip("Everything")).borderTopColor,
    getComputedStyle(chip("Manga")).borderTopColor,
    getComputedStyle(chip("Manga")).backgroundColor,
    getComputedStyle(chip("Manga")).fontWeight,
  ]).toEqual([
    resolvedColour("--input-border", "color"),
    "rgba(0, 0, 0, 0)",
    resolvedColour("--muted", "backgroundColor"),
    "500",
  ]);
});
