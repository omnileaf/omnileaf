import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import { wordsBoxOf } from "../../../tests/components/words-box";

import { followCorePlatform } from "#lib/page/platform.ts";

import FilterToggles from "./FilterToggles.svelte";

const OPTIONS = [
  { value: "cbz", label: "CBZ" },
  { value: "epub", label: "EPUB" },
] as const;
const NARROW_WINDOW = { width: 390, height: 800 } as const;
const WIDE_WINDOW = { width: 1024, height: 800 } as const;

function renderToggles(chosen: readonly string[]) {
  return render(FilterToggles, {
    label: "Format",
    options: OPTIONS,
    chosen,
    onToggle: () => undefined,
  });
}

function chip(): HTMLElement {
  const element = page.getByRole("button", { name: "CBZ" }).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the chip drew no element");
  }
  return element;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws an unchosen chip as a native capsule on an iOS phone", async () => {
  await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await renderToggles([]);
  const element = chip();
  const style = getComputedStyle(element);

  expect({
    isCapsule:
      Number.parseFloat(style.borderTopLeftRadius) >=
      element.getBoundingClientRect().height / 2,
    hasNoBorder: style.borderTopWidth === "0px",
    height: element.getBoundingClientRect().height,
    fill: style.backgroundColor,
  }).toEqual({
    isCapsule: true,
    hasNoBorder: true,
    height: 28,
    fill: resolvedColour("--color-native-button-outline", "backgroundColor"),
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`raises the chosen chip onto the accent-soft fill on an iOS phone in ${theme}`, async () => {
    await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
    document.documentElement.dataset.theme = theme;
    followCorePlatform("ios");
    await renderToggles(["cbz"]);
    const style = getComputedStyle(chip());

    expect({ fill: style.backgroundColor, ink: style.color }).toEqual({
      fill: resolvedColour("--color-native-accent-soft", "backgroundColor"),
      ink: resolvedColour("--foreground", "color"),
    });
  });
}

test("fills the chip as a borderless capsule on an iOS tablet too", async () => {
  await page.viewport(WIDE_WINDOW.width, WIDE_WINDOW.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await renderToggles([]);
  const style = getComputedStyle(chip());

  expect(style.backgroundColor).toBe(
    resolvedColour("--color-native-button-outline", "backgroundColor"),
  );
  expect(style.borderTopWidth).toBe("0px");
  expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(
    chip().getBoundingClientRect().height / 2,
  );
});

test("keeps a chosen chip on the chip fill off iOS", async () => {
  await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("linux");
  await renderToggles(["cbz"]);

  expect(getComputedStyle(chip()).backgroundColor).toBe(
    resolvedColour("--color-chip", "backgroundColor"),
  );
});

test("keeps the capsule fill while a pointer hovers an unchosen chip on an iOS phone", async () => {
  await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  await renderToggles([]);
  await page.getByRole("button", { name: "CBZ" }).hover();

  expect(getComputedStyle(chip()).backgroundColor).toBe(
    resolvedColour("--color-native-button-outline", "backgroundColor"),
  );
});

const ANDROID_CHECK_SIZE = 18;

test("leads a chosen chip with an 18px Material check on an Android phone", async () => {
  await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
  followCorePlatform("android");
  await renderToggles(["cbz"]);

  const check = chip().querySelector("[data-icon='check']");

  expect(check?.getBoundingClientRect().width).toBe(ANDROID_CHECK_SIZE);
  expect(chip().querySelector("svg")).toBeNull();
});

test("keeps the Lucide check in a chosen chip on a Windows window", async () => {
  await page.viewport(WIDE_WINDOW.width, WIDE_WINDOW.height);
  followCorePlatform("windows");
  await renderToggles(["cbz"]);

  expect(chip().querySelector("svg")).not.toBeNull();
  expect(chip().querySelector("[data-icon='check']")).toBeNull();
});

async function androidChipInsets(chosen: readonly string[]) {
  await page.viewport(NARROW_WINDOW.width, NARROW_WINDOW.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await renderToggles(chosen);
  const box = chip().getBoundingClientRect();
  const words = wordsBoxOf(chip());
  const check = chip().querySelector("[data-icon='check']");
  return {
    check:
      check === null
        ? undefined
        : Math.round(check.getBoundingClientRect().left - box.left),
    words: Math.round(words.left - box.left),
    end: Math.round(box.right - words.right),
  };
}

test("puts a chosen chip's check 8px in and its name 34px in on an Android phone", async () => {
  expect(await androidChipInsets(["cbz"])).toEqual({
    check: 8,
    words: 34,
    end: 16,
  });
});

test("draws an unchosen chip's outline inside it, 16px either side of its name, on an Android phone", async () => {
  const insets = await androidChipInsets([]);

  expect(insets).toEqual({ check: undefined, words: 16, end: 16 });
  expect(getComputedStyle(chip()).boxShadow).toContain(
    resolvedColour("--native-color-button-outline-edge", "color"),
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`outlines linux's unchosen chip as a filled pill in ${theme}`, async () => {
    await page.viewport(WIDE_WINDOW.width, WIDE_WINDOW.height);
    document.documentElement.dataset.theme = theme;
    followCorePlatform("linux");
    await renderToggles([]);
    const style = getComputedStyle(chip());

    expect({
      isPill:
        Number.parseFloat(style.borderTopLeftRadius) >=
        chip().getBoundingClientRect().height / 2,
      edge: style.borderTopColor,
      fill: style.backgroundColor,
    }).toEqual({
      isPill: true,
      edge: resolvedColour("--input-border", "color"),
      fill: resolvedColour("--color-input-fill", "backgroundColor"),
    });
  });
}
