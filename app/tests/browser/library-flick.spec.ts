import type { Page } from "@playwright/test";

import { SCREENS } from "../../playwright.config.ts";

import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { jumpPartway } from "./steady-scroll.ts";

const LIBRARY = sampleSeries(400);
const FRAMES_TO_ANSWER = 10;
const PARTWAY = 0.5;

interface Flick {
  /** How much of a screen each frame moves by. */
  readonly screens: number;
  readonly frames: number;
}

interface FlickFrame {
  /** How much of the screen has no rows yet as the browser scrolls on by itself, before the page draws again. */
  readonly bareAtFirst: number;
  /** How many titles are on the screen once the page has drawn. */
  readonly titles: number;
}

/** Scrolls on every frame, and tells what each one shows. */
function framesDuring(
  page: Page,
  { screens, frames }: Flick,
): Promise<readonly FlickFrame[]> {
  return page.getByRole("main").evaluate(
    async (main, [step, steps]) => {
      const bare = (): number => {
        const view = main.getBoundingClientRect();
        const rows = [...main.querySelectorAll("li[aria-posinset]")];
        const top = rows[0]?.getBoundingClientRect().top ?? view.bottom;
        const bottom = rows.at(-1)?.getBoundingClientRect().bottom ?? view.top;
        return Math.round(
          Math.max(0, top - view.top) + Math.max(0, view.bottom - bottom),
        );
      };
      const titles = (): number => {
        const view = main.getBoundingClientRect();
        return [...main.querySelectorAll("li [data-series-id] p")].filter(
          (title) => {
            const box = title.getBoundingClientRect();
            return (
              box.height > 0 && box.bottom > view.top && box.top < view.bottom
            );
          },
        ).length;
      };
      const drawn = (): Promise<void> =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            setTimeout(resolve);
          });
        });
      const shown: FlickFrame[] = [];
      for (let taken = 0; taken < steps; taken += 1) {
        main.scrollBy({ top: step * main.clientHeight, behavior: "instant" });
        const bareAtFirst = bare();
        await drawn();
        shown.push({ bareAtFirst, titles: titles() });
      }
      return shown;
    },
    [screens, frames] as const,
  );
}

function framesDrawn(page: Page, count: number): Promise<void> {
  return page.evaluate(
    (awaited) =>
      new Promise((resolve) => {
        let left = awaited;
        const next = (): void => {
          left -= 1;
          if (left < 0) {
            resolve();
          } else {
            requestAnimationFrame(next);
          }
        };
        next();
      }),
    count,
  );
}

let answering: Page | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: async (after, listing) => {
      if (after !== null && answering !== undefined) {
        await framesDrawn(answering, FRAMES_TO_ANSWER);
      }
      return pagedSeries(() => LIBRARY)(after, listing);
    },
    librarySeriesCount: () => LIBRARY.length,
  },
});

test.beforeEach(async ({ page }) => {
  answering = undefined;
  await page.goto("/");
  await expect(
    page.getByRole("main").locator("li [data-series-id]").first(),
  ).toBeVisible();
  await framesPassed(page);
});

test.describe("on a phone's screen", () => {
  test.use({ viewport: SCREENS.phone.viewport });

  test(
    "shows titles in every frame of a flick while the next series take a while to come",
    { tag: "@native" },
    async ({ page }) => {
      answering = page;

      const frames = await framesDuring(page, { screens: 0.25, frames: 28 });

      expect(frames.filter(({ titles }) => titles === 0)).toEqual([]);
    },
  );
});

for (const { way, screens } of [
  { way: "down", screens: 0.8 },
  { way: "up", screens: -0.8 },
]) {
  test(
    `has the rows a flick ${way} comes to drawn before it gets there`,
    { tag: "@native" },
    async ({ page }) => {
      await jumpPartway(page, PARTWAY);

      const frames = await framesDuring(page, { screens, frames: 6 });

      expect(
        frames.slice(1).filter(({ bareAtFirst }) => bareAtFirst > 0),
      ).toEqual([]);
    },
  );
}
