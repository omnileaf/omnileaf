import { expect, type Locator, type Page } from "@playwright/test";

import { androidArtworkInPlace, settle } from "../browser/fixtures.ts";
import { brokenImages } from "./drawn-images.ts";

export const FIXED_NOW = new Date("2026-01-15T09:30:00Z");

const TIMERS_DUE_WITHIN_MS = 60_000;

export async function fixTheClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_NOW);
}

/** Playwright's fixed time pins only the date while the page's timers keep running in real time, so this fires every timer due within a minute once and then holds them all still. */
export async function fireDueTimersThenHold(page: Page): Promise<void> {
  await page.clock.pauseAt(FIXED_NOW.getTime() + TIMERS_DUE_WITHIN_MS);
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
  await androidArtworkInPlace(page);
  await settle(subject);
  await expect
    .poll(() => imagesInViewNotDrawn(page), {
      message: "every image in view has drawn",
    })
    .toEqual([]);
  const broken = brokenImages(
    await page.evaluate(() =>
      Array.from(document.images, ({ src, complete, naturalWidth }) => ({
        src,
        complete,
        naturalWidth,
      })),
    ),
  );
  if (broken.length > 0) {
    throw new Error(`these images failed to load: ${broken.join(", ")}`);
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter((image) => image.complete)
        .map((image) => image.decode()),
    );
  });
}

async function finiteAnimationsLeft(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const left: string[] = [];
    for (const animation of document.getAnimations()) {
      if (
        animation.timeline !== document.timeline ||
        animation.effect?.getComputedTiming().endTime === Infinity
      ) {
        continue;
      }
      animation.finish();
      if (animation.playState !== "finished") {
        left.push(animation.id || animation.constructor.name);
      }
    }
    if (document.querySelector("[data-starting-style]") !== null) {
      left.push("a part still held in its starting style");
    }
    return left;
  });
}

/** Settles what moves without the page's frames or timers, which a held clock stops. */
export async function finishMovingWhileHeld(page: Page): Promise<void> {
  await expect
    .poll(() => finiteAnimationsLeft(page), {
      message: "every finite animation has finished",
    })
    .toEqual([]);
}

export async function readyToShoot(subject: Locator): Promise<void> {
  await subject.scrollIntoViewIfNeeded();
  await settleDrawing(subject);
}
