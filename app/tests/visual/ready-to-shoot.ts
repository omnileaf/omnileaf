import { expect, type Locator, type Page } from "@playwright/test";

import { settle } from "../browser/fixtures.ts";

export const FIXED_NOW = new Date("2026-01-15T09:30:00Z");

export async function fixTheClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
}

async function imagesInViewNotDrawn(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const images = Array.from(document.images);
        if (images.length === 0) {
          resolve([]);
          return;
        }
        const observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          resolve(
            entries
              .filter(({ isIntersecting }) => isIntersecting)
              .map(({ target }) => target)
              .filter(
                (image): image is HTMLImageElement =>
                  image instanceof HTMLImageElement && image.naturalWidth === 0,
              )
              .map((image) => image.currentSrc || image.src),
          );
        });
        for (const image of images) {
          observer.observe(image);
        }
      }),
  );
}

export async function settleDrawing(subject: Locator): Promise<void> {
  const page = subject.page();
  await settle(subject);
  await expect
    .poll(() => imagesInViewNotDrawn(page), {
      message: "every image in view has drawn",
    })
    .toEqual([]);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter((image) => image.complete)
        .map((image) => image.decode()),
    );
  });
}

export async function readyToShoot(subject: Locator): Promise<void> {
  await subject.scrollIntoViewIfNeeded();
  await settleDrawing(subject);
}
