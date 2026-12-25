import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

export const MANGA = sampleSeriesId(4);
export const LONG_STRIP = sampleSeriesId(20);

/** The library the designs draw, on an Android phone. */
export function designsOnAndroid(
  asked: Readonly<Record<string, string>> = {},
): FakeBackend {
  return sampleLibraryOn("android", { content: "designs", ...asked });
}

export async function openSeriesPage(page: Page, id: string): Promise<void> {
  await serveSampleArt(page);
  await page.goto(`/series/${id}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

export async function continueReading(page: Page, id: string): Promise<void> {
  await openSeriesPage(page, id);
  await page.getByRole("link", { name: /^Continue/ }).click();
}

/** Where a pseudo-element with set insets is drawn, in the page's own pixels. */
export async function boxOfBefore(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  return locator.evaluate((element) => {
    const host = element.getBoundingClientRect();
    const layer = getComputedStyle(element, "::before");
    return {
      x: host.x + element.clientLeft + Number.parseFloat(layer.left),
      y: host.y + element.clientTop + Number.parseFloat(layer.top),
      width: Number.parseFloat(layer.width),
      height: Number.parseFloat(layer.height),
    };
  });
}
