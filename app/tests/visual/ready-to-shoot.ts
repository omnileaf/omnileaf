import type { Locator, Page } from "@playwright/test";

import { settle } from "../browser/fixtures.ts";

const FIXED_NOW = new Date("2026-01-15T09:30:00Z");

export async function fixTheClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
}

export async function readyToShoot(subject: Locator): Promise<void> {
  await subject.scrollIntoViewIfNeeded();
  await settle(subject);
  await subject.page().evaluate(async () => {
    await document.fonts.ready;
    const shown = Array.from(document.images).filter((image) => {
      const box = image.getBoundingClientRect();
      return box.bottom > 0 && box.top < window.innerHeight;
    });
    await Promise.all(shown.map((image) => image.decode()));
  });
}
