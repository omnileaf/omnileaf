import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, settle, test } from "./fixtures.ts";
import { expectNoticeUp } from "./notice-shown.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";

const SCREENS = [
  { width: 320, height: 640 },
  { width: 412, height: 915 },
] as const;
const RESTORED =
  "Library restored from 11 October 2026. Newer backups couldn’t be read.";
const LINK_TITLE = "Already have comics or books?";
const SKIP = "Skip, I’ll add them later";
const STEP_OF_A_DRAG = 40;
const SYSTEM_BAR = 48;
const WHOLE_PAGE = 10_000;
const MANY_FOLDERS = Array.from({ length: 10 }, (_, index) => ({
  name: `Folder ${String(index + 1)}`,
  place: "Internal storage",
}));
const STAYING_NOTICE = "[data-sonner-toast] > div";

interface CoverWatch {
  frames: number;
  covered: string[];
}

declare global {
  interface Window {
    coverWatch?: CoverWatch;
  }
}

/** Notes, on every frame where neither the step nor the notice is moving in, each step button the notice lies over. */
async function watchForCoveredButtons(page: Page): Promise<void> {
  await page.evaluate((notice) => {
    const watch: CoverWatch = { frames: 0, covered: [] };
    window.coverWatch = watch;
    const look = (): void => {
      requestAnimationFrame(look);
      const card = document.querySelector(notice);
      const isMoving = document
        .getAnimations()
        .some(({ playState }) => playState === "running");
      if (card === null || isMoving) {
        return;
      }
      watch.frames += 1;
      const over = card.getBoundingClientRect();
      for (const button of document.querySelectorAll("main footer button")) {
        const box = button.getBoundingClientRect();
        if (box.height > 0 && over.bottom > box.top && over.top < box.bottom) {
          watch.covered.push(
            `${document.querySelector("h1")?.textContent.trim() ?? ""}: ${button.textContent.trim()} at ${String(box.top)} under a notice at ${String(over.top)} to ${String(over.bottom)}, scrolled ${String(window.scrollY)}`,
          );
        }
      }
    };
    look();
  }, STAYING_NOTICE);
}

async function expectNothingCovered(page: Page): Promise<void> {
  const before = await page.evaluate(() => window.coverWatch?.frames ?? 0);
  await expect
    .poll(() => page.evaluate(() => window.coverWatch?.frames ?? 0))
    .toBeGreaterThan(before + 10);
  expect(
    await page.evaluate(() => [...new Set(window.coverWatch?.covered)]),
  ).toEqual([]);
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

async function scrollBy(page: Page, distance: number): Promise<void> {
  await page.evaluate((by) => {
    window.scrollBy(0, by);
  }, distance);
}

/** Scrolls until a button's lower edge meets the screen's, which leaves the padding under it below the screen. */
async function scrollJustIntoView(target: Locator): Promise<void> {
  await target.evaluate((element) => {
    element.scrollIntoView({ block: "end" });
  });
}

test.describe(
  "a notice shown while the first-launch step changes on an Android phone",
  { tag: "@native" },
  () => {
    const sample = freshSampleLibraryOn("android", {
      launch: "first",
      home: "backups",
    });
    test.use({
      backend: {
        ...sample.backend,
        chooseHomeBackup: async (unreadable) => ({
          ...(await sample.backend.chooseHomeBackup(unreadable)),
          madeOn: "2026-10-11",
          skippedNewer: true,
        }),
        foldersToLink: async () => {
          const held = await sample.backend.foldersToLink();
          return held.restored ? { ...held, folders: MANY_FOLDERS } : held;
        },
      },
      timezoneId: "UTC",
      locale: "en-GB",
    });

    async function openBackupsHere(page: Page): Promise<void> {
      sample.startAfresh();
      await serveSampleArt(page);
      await page.goto("/first-launch");
      await button(page, "Get started").tap();
      await expect(heading(page, "Backups are here")).toBeFocused();
    }

    async function restoreTheNewest(page: Page): Promise<void> {
      await button(page, "Restore the newest").tap();
      await expect(heading(page, LINK_TITLE)).toBeFocused();
      await expectNoticeUp(page, RESTORED);
    }

    test("stays above the system bar while the step's buttons are below the screen", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android phones restore a backup");
      await page.setViewportSize(SCREENS[0]);
      await openBackupsHere(page);
      await page.evaluate((inset) => {
        document.documentElement.style.setProperty(
          "--system-inset-bottom",
          `${String(inset)}px`,
        );
      }, SYSTEM_BAR);

      await restoreTheNewest(page);

      await expect(button(page, SKIP)).not.toBeInViewport();
      const card = page.locator(STAYING_NOTICE);
      await settle(card.locator(".."));
      const { y, height } = await boxOf(card);
      expect(y + height).toBeLessThanOrEqual(SCREENS[0].height - SYSTEM_BAR);
    });

    for (const screen of SCREENS) {
      test(`never lies over a step's buttons on a ${String(screen.width)} by ${String(screen.height)} screen, wherever the step is scrolled`, async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "android", "Android phones restore a backup");
        await page.setViewportSize(screen);
        await openBackupsHere(page);
        await watchForCoveredButtons(page);

        await restoreTheNewest(page);

        await expectNothingCovered(page);

        const skip = button(page, SKIP);
        await scrollJustIntoView(skip);
        await expect(skip).toBeInViewport({ ratio: 1 });
        await expectNothingCovered(page);
        await scrollBy(page, -STEP_OF_A_DRAG);
        await expectNothingCovered(page);
        await scrollBy(page, WHOLE_PAGE);
        await expectNothingCovered(page);
        await scrollBy(page, -WHOLE_PAGE);
        await expectNothingCovered(page);

        await skip.tap();
        await expect(button(page, "Open my library")).toBeVisible();
        await expectNothingCovered(page);
        await expectNoticeUp(page, RESTORED);
      });
    }
  },
);
