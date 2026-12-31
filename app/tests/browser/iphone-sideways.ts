import type { Locator, Page, ViewportSize } from "@playwright/test";

import { boxOf, expect, isUncovered, viewportOf } from "./fixtures.ts";
import { type Control, controlsShown } from "./reader-controls.ts";

export const SIDEWAYS_SIZES: readonly ViewportSize[] = [
  { width: 844, height: 390 },
  { width: 932, height: 430 },
  { width: 667, height: 375 },
];
export const UPRIGHT: ViewportSize = { width: 390, height: 844 };
export const NOTCH = 59;
export const HOME_BAR = 21;
const PART_PIXEL = 1;

export interface SideInsets {
  readonly left: number;
  readonly right: number;
}

export const NOTCH_SIDES: Readonly<Record<string, SideInsets>> = {
  "both sides": { left: NOTCH, right: NOTCH },
  "the left": { left: NOTCH, right: 0 },
  "the right": { left: 0, right: NOTCH },
};

/** Keeps the room iOS keeps at the sides of a turned iPhone, and lets it go again once the phone is upright. */
export async function keepNotch(
  page: Page,
  sides: SideInsets = { left: NOTCH, right: NOTCH },
): Promise<void> {
  await page.addInitScript(
    ({ left, right, home }) => {
      const keepClear = (): void => {
        const isSideways = innerWidth > innerHeight;
        const { style } = document.documentElement;
        style.setProperty(
          "--system-inset-left",
          `${String(isSideways ? left : 0)}px`,
        );
        style.setProperty(
          "--system-inset-right",
          `${String(isSideways ? right : 0)}px`,
        );
        style.setProperty("--system-inset-bottom", `${String(home)}px`);
      };
      document.addEventListener("DOMContentLoaded", keepClear);
      addEventListener("resize", keepClear);
    },
    { ...sides, home: HOME_BAR },
  );
}

function reachesUnder(
  { box }: Control,
  { left, right }: SideInsets,
  width: number,
): boolean {
  return (
    box.x < left - PART_PIXEL || box.x + box.width > width - right + PART_PIXEL
  );
}

/** Names each control that reaches under the notch or the rounded corners beside it. */
export async function pressedUnderNotch(
  page: Page,
  sides: SideInsets,
): Promise<string[]> {
  const { width } = viewportOf(page);
  return (await controlsShown(page))
    .filter((control) => reachesUnder(control, sides, width))
    .map(({ name }) => name);
}

export async function expectClearOfHomeBar(part: Locator): Promise<void> {
  const { height } = viewportOf(part.page());
  const box = await boxOf(part);
  expect(box.y + box.height).toBeLessThanOrEqual(
    height - HOME_BAR + PART_PIXEL,
  );
}

/** Scrolls a part's own scroller until the part can be pressed in full, as someone holding the phone would. */
export async function expectReachable(part: Locator): Promise<void> {
  await part.evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await expect.poll(() => isUncovered(part)).toBe(true);
}
