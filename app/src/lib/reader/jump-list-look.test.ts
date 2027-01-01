import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import { resolvedColour } from "../../../tests/components/resolved-colour";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import JumpToBookListHarness from "./JumpToBookListHarness.svelte";

const PHONE = { width: 400, height: 800 };
const BADGE = { height: 24, paddingInline: "8px", tracking: "0.5px" };
const PROGRESS_ROW = { height: 88, paddingBlock: "12px" };
const LONG_TITLE =
  "Chapter 148 · The Harbour Gate at Night, Where the Lanterns Burn";
const DETAIL_ICON = 16;
const ANDROID_BAR = { width: 120, gapAbove: 8 };
const IPHONE_BAR_WIDTH = 56;

const ListWithAppContext = WithAppContext<{
  platform: Platform;
  currentTitle?: string | undefined;
}>;

async function openList(
  platform: Platform,
  currentTitle?: string,
  size: { width: number; height: number } = PHONE,
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(size.width, size.height);
  await render(ListWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: JumpToBookListHarness,
    pageProps: { platform, currentTitle },
  });
}

function rowTitle(title: string): HTMLElement {
  const element = [
    ...document.querySelectorAll<HTMLElement>("li a span"),
  ].findLast((span) => span.textContent.trim() === title);
  if (element === undefined) {
    throw new Error(`the list drew no ${title}`);
  }
  return element;
}

function badge(): HTMLElement {
  const element = document.querySelector("[data-slot='badge']");
  if (!(element instanceof HTMLElement)) {
    throw new Error("the list drew no badge");
  }
  return element;
}

function currentRowBar(): { bar: DOMRect; lineAbove: DOMRect } {
  const row = document.querySelector("[aria-current='true']");
  const bar = row?.querySelector("[role='progressbar']");
  const line = row?.querySelector("[data-slot='item-description']");
  if (bar == null || line == null) {
    throw new Error("the current row drew no bar under its page line");
  }
  return {
    bar: bar.getBoundingClientRect(),
    lineAbove: line.getBoundingClientRect(),
  };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("keeps a read book's title in the strong ink on Android", async () => {
  await openList("android");

  expect(getComputedStyle(rowTitle("Volume 1")).color).toBe(
    getComputedStyle(rowTitle("Volume 3")).color,
  );
});

test("colours Android's Reading badge in the accent, 24 tall with 8 either side and 0.5 tracking", async () => {
  await openList("android");
  const style = getComputedStyle(badge());

  expect(style.backgroundColor).toBe(
    resolvedColour("--native-color-button-primary", "backgroundColor"),
  );
  expect(style.color).toBe(
    resolvedColour("--native-color-on-button-primary", "color"),
  );
  expect(badge().getBoundingClientRect().height).toBe(BADGE.height);
  expect(style.paddingLeft).toBe(BADGE.paddingInline);
  expect(style.letterSpacing).toBe(BADGE.tracking);
});

test("gives Android's row with a progress bar 12 above and below and 88 in all", async () => {
  await openList("android");
  const row = document.querySelector<HTMLElement>("[aria-current='true']");
  if (row === null) {
    throw new Error("the list drew no current row");
  }
  const style = getComputedStyle(row);

  expect([style.paddingTop, style.paddingBottom]).toEqual([
    PROGRESS_ROW.paddingBlock,
    PROGRESS_ROW.paddingBlock,
  ]);
  expect(row.getBoundingClientRect().height).toBe(PROGRESS_ROW.height);
});

test("draws Android's current row bar 120 wide, 8 under its page line", async () => {
  await openList("android");
  const { bar, lineAbove } = currentRowBar();

  expect(bar.width).toBeCloseTo(ANDROID_BAR.width, 0);
  expect(bar.top - lineAbove.bottom).toBeCloseTo(ANDROID_BAR.gapAbove, 0);
});

test("draws the iPhone's current row bar 56 wide, beside its page line", async () => {
  await openList("ios");

  const { bar, lineAbove } = currentRowBar();

  expect(bar.width).toBeCloseTo(IPHONE_BAR_WIDTH, 0);
  expect(bar.top).toBeLessThan(lineAbove.bottom);
  expect(bar.left).toBeGreaterThanOrEqual(lineAbove.right);
});

test("moves Android's Reading badge under a title too long to share its line", async () => {
  await openList("android", LONG_TITLE);
  const title = rowTitle(`Volume 2 · ${LONG_TITLE}`).getBoundingClientRect();
  const reading = badge().getBoundingClientRect();

  expect(reading.top).toBeGreaterThanOrEqual(title.bottom);
  expect(reading.left).toBe(title.left);
});

test("draws Android's bookmark marks in the muted colour of the line below", async () => {
  await openList("android");
  const mark = document.querySelector("li a [data-icon='bookmark']");
  const line = document.querySelector("li a [data-slot='item-description']");
  if (mark === null || line === null) {
    throw new Error("the list drew no bookmark mark");
  }

  expect(getComputedStyle(mark).color).toBe(getComputedStyle(line).color);
});

test("draws Android's check and bookmark as 16 Material icons", async () => {
  await openList("android");
  const icons = [...document.querySelectorAll("li a [data-icon]")];

  expect(icons.map((icon) => icon.getAttribute("data-icon"))).toEqual(
    expect.arrayContaining(["check", "bookmark"]),
  );
  for (const icon of icons) {
    expect(icon.getBoundingClientRect().width).toBe(DETAIL_ICON);
  }
});

test("keeps the iPhone's read title in the strong ink beside the kit's own check", async () => {
  await openList("ios");

  expect(getComputedStyle(rowTitle("Volume 1")).color).toBe(
    getComputedStyle(rowTitle("Volume 3")).color,
  );
  expect(document.querySelector("li a [data-icon='check']")).not.toBeNull();
});

test.each([
  { width: 834, height: 1194 },
  { width: 1180, height: 820 },
])("draws the iPad's rows as the iPhone's at $width wide", async (size) => {
  const rowLooks = (): string[][] =>
    [...document.querySelectorAll("li a")].map((row) => {
      const { minHeight, paddingInline, display, backgroundColor } =
        getComputedStyle(row);
      return [minHeight, paddingInline, display, backgroundColor];
    });
  await openList("ios");
  const onIphone = rowLooks();

  await openList("ios", undefined, size);

  expect(rowLooks()).toEqual(onIphone);
  expect(currentRowBar().bar.width).toBe(IPHONE_BAR_WIDTH);
});
