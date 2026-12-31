import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import type { Platform } from "#lib/ipc/bindings.ts";

import ToggleGroupHarness from "./ToggleGroupHarness.svelte";

interface SegmentLook {
  readonly platform: Platform;
  readonly height: number;
  readonly innerCorner: string;
  readonly outerCorner: string;
  readonly chosenFill: string;
  readonly otherFill: string | undefined;
}

const DESKTOP_WINDOW = { width: 1280, height: 800 } as const;
const PHONE_WINDOW = { width: 390, height: 844 } as const;
const PILL_CORNER = "9999px";
const CLEAR = "rgba(0, 0, 0, 0)";
const FULL_CORNER = "3.35544e+07px";

const LOOKS: readonly SegmentLook[] = [
  {
    platform: "linux",
    height: 28,
    innerCorner: FULL_CORNER,
    outerCorner: PILL_CORNER,
    chosenFill: "--color-raised",
    otherFill: undefined,
  },
  {
    platform: "macos",
    height: 28,
    innerCorner: "6px",
    outerCorner: "6px",
    chosenFill: "--accent",
    otherFill: "--background",
  },
  {
    platform: "windows",
    height: 32,
    innerCorner: "4px",
    outerCorner: "4px",
    chosenFill: "--primary",
    otherFill: "--windows-control",
  },
];

function colourOf(token: string): string {
  return resolvedColour(token, "backgroundColor");
}

function inkOf(token: string): string {
  return resolvedColour(token, "color");
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const look of LOOKS) {
  test(`draws the ${look.platform} segments at their own height, corners and fills`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    await render(ToggleGroupHarness);

    const chosen = page.getByRole("radio", { name: "Grid" }).element();
    const middle = page.getByRole("radio", { name: "Compact" }).element();

    expect(middle.getBoundingClientRect().height).toBeCloseTo(look.height, 0);
    expect(getComputedStyle(middle).borderTopLeftRadius).toBe(look.innerCorner);
    expect(getComputedStyle(chosen).backgroundColor).toBe(
      colourOf(look.chosenFill),
    );
    expect(getComputedStyle(middle).backgroundColor).toBe(
      look.otherFill === undefined ? CLEAR : colourOf(look.otherFill),
    );
  });
}

for (const look of LOOKS) {
  test(`rounds the outer corners of the ${look.platform} segments to ${look.outerCorner}`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    await render(ToggleGroupHarness);

    const first = page.getByRole("radio", { name: "Grid" }).element();
    const last = page.getByRole("radio", { name: "List" }).element();

    expect(getComputedStyle(first).borderTopLeftRadius).toBe(look.outerCorner);
    expect(getComputedStyle(last).borderBottomRightRadius).toBe(
      look.outerCorner,
    );
  });
}

test("rounds the ends of the Android segments into a pill", async () => {
  await page.viewport(PHONE_WINDOW.width, PHONE_WINDOW.height);
  document.documentElement.dataset.platform = "android";
  document.documentElement.dataset.theme = "light";
  await render(ToggleGroupHarness);

  const first = page.getByRole("radio", { name: "Grid" }).element();
  const last = page.getByRole("radio", { name: "List" }).element();

  expect(getComputedStyle(first).borderTopLeftRadius).toBe(PILL_CORNER);
  expect(getComputedStyle(last).borderBottomRightRadius).toBe(PILL_CORNER);
});

test("writes the chosen Windows segment in the colour on the accent", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
  document.documentElement.dataset.platform = "windows";
  document.documentElement.dataset.theme = "light";
  await render(ToggleGroupHarness);

  const chosen = page.getByRole("radio", { name: "Grid" }).element();

  expect(getComputedStyle(chosen).color).toBe(inkOf("--primary-foreground"));
});

for (const theme of ["light", "dark"] as const) {
  test(`slides linux's segments in one muted pill track in ${theme}`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = "linux";
    document.documentElement.dataset.theme = theme;
    await render(ToggleGroupHarness);

    const track = page.getByRole("group", { name: "Show" }).element();
    const chosen = page.getByRole("radio", { name: "Grid" }).element();
    const other = page.getByRole("radio", { name: "Compact" }).element();

    expect(track.getBoundingClientRect().height).toBe(36);
    expect(getComputedStyle(track).backgroundColor).toBe(colourOf("--muted"));
    expect(getComputedStyle(chosen).color).toBe(inkOf("--foreground"));
    expect(getComputedStyle(chosen).boxShadow).toContain("0px 0px 0px 1px");
    expect(getComputedStyle(other).borderTopColor).toBe(CLEAR);
    expect(getComputedStyle(other).color).toBe(inkOf("--color-tab-idle"));
  });
}
