import type { Locator, Page } from "@playwright/test";

import { centreOf, handOverAtOnce } from "./busy-hold.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, framesPassed, test } from "./fixtures.ts";
import {
  answeringOnceReleased,
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { devToolsFinger } from "./touch-finger.ts";

const HOME_TITLE = "Where Omnileaf saves your data";
const BACKUPS_TITLE = "Backups are here";
const LINK_TITLE = "Already have comics or books?";
const SPINNER_DELAY_MS = 200;
const WAIT_LIMIT_MS = 5000;

const sample = freshSampleLibraryOn("android", {
  launch: "first",
  home: "backups",
});
const looks: HeldReads = { isHolding: false, waiting: [] };
const folders: HeldReads = { isHolding: false, waiting: [] };
const home = { holdsBackups: true, restores: 0 };

const BACKEND: FakeBackend = {
  ...sample.backend,
  ...answeringOnceReleased(folders, {
    libraryFolders: sample.backend.libraryFolders,
  }),
  homeBackupMadeOn: async () => {
    await answerOnceReleased(looks);
    return home.holdsBackups ? sample.backend.homeBackupMadeOn() : null;
  },
  chooseHomeBackup: (unreadable) => {
    home.restores += 1;
    return sample.backend.chooseHomeBackup(unreadable);
  },
};

test.use({ backend: BACKEND });

test.beforeEach(async ({ page, platform }) => {
  test.skip(platform !== "android", "Android phones look for backups");
  sample.startAfresh();
  releaseEvery(looks);
  releaseEvery(folders);
  home.holdsBackups = true;
  home.restores = 0;
  await serveSampleArt(page);
});

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

async function openHomeStep(page: Page): Promise<void> {
  await page.goto("/first-launch");
  await button(page, "Get started").tap();
  await expect(heading(page, HOME_TITLE)).toBeFocused();
}

async function openHomeStepUnanswered(page: Page): Promise<void> {
  looks.isHolding = true;
  await openHomeStep(page);
  await expect.poll(() => looks.waiting.length).toBe(1);
}

/** Lets the answer reach the page and be drawn, had nothing held it back. */
async function answerAndDraw(page: Page, held: HeldReads): Promise<void> {
  releaseEvery(held);
  await framesPassed(page);
  await framesPassed(page);
}

test.describe(
  "the home folder step before it is known whether it holds backups",
  { tag: "@native" },
  () => {
    test("holds still under a finger on Continue, then shows the backups without restoring", async ({
      page,
    }) => {
      await openHomeStepUnanswered(page);
      const finger = await devToolsFinger(
        page,
        await centreOf(button(page, "Continue")),
        { steps: 1 },
      );

      await answerAndDraw(page, looks);
      await expect(heading(page, HOME_TITLE)).toBeVisible();
      await finger.release();

      await expect(heading(page, BACKUPS_TITLE)).toBeFocused();
      await framesPassed(page);
      await expect(heading(page, BACKUPS_TITLE)).toBeVisible();
      expect(home.restores).toBe(0);
    });

    test("shows the backups once a finger that pressed nothing has lifted", async ({
      page,
    }) => {
      await openHomeStepUnanswered(page);
      const finger = await devToolsFinger(
        page,
        await centreOf(heading(page, HOME_TITLE)),
        { steps: 1 },
      );

      await answerAndDraw(page, looks);
      await expect(heading(page, HOME_TITLE)).toBeVisible();
      await finger.release();

      await expect(heading(page, BACKUPS_TITLE)).toBeVisible();
    });

    test("shows the backups by itself while nothing is pressed", async ({
      page,
    }) => {
      await openHomeStepUnanswered(page);

      releaseEvery(looks);

      await expect(heading(page, BACKUPS_TITLE)).toBeFocused();
    });

    for (const [holdsBackups, next] of [
      [true, BACKUPS_TITLE],
      [false, LINK_TITLE],
    ] as const) {
      test(`Continue waits for the answer, then shows "${next}"`, async ({
        page,
      }) => {
        home.holdsBackups = holdsBackups;
        await openHomeStepUnanswered(page);
        const on = button(page, "Continue");

        await on.tap();
        await expect(on).toHaveAttribute("aria-busy", "true");
        await expect(heading(page, HOME_TITLE)).toBeVisible();
        releaseEvery(looks);

        await expect(heading(page, next)).toBeFocused();
        expect(home.restores).toBe(0);
        await button(page, "Back").tap();
        await expect(
          heading(page, holdsBackups ? "Welcome to Omnileaf" : HOME_TITLE),
        ).toBeFocused();
        if (!holdsBackups) {
          await expect(on).not.toHaveAttribute("aria-busy", "true");
        }
      });
    }

    test("Continue shows it is working only after a moment", async ({
      page,
    }) => {
      await openHomeStepUnanswered(page);

      const busyAfterMs = await button(page, "Continue").evaluate(
        (pressed: HTMLButtonElement) =>
          new Promise<number>((settle) => {
            const pressedAt = performance.now();
            new MutationObserver(() => {
              if (pressed.ariaBusy === "true") {
                settle(performance.now() - pressedAt);
              }
            }).observe(pressed, { attributes: true });
            pressed.click();
          }),
      );

      expect(busyAfterMs).toBeGreaterThanOrEqual(SPINNER_DELAY_MS - 1);
    });

    for (const [unanswered, held] of [
      ["whether there are backups", looks],
      ["where the home folder is", folders],
    ] as const) {
      test(`Continue goes on after five seconds without an answer to ${unanswered}, and a late one changes nothing`, async ({
        page,
      }) => {
        held.isHolding = true;
        await openHomeStep(page);
        await expect.poll(() => held.waiting.length).toBeGreaterThan(0);
        await page.clock.install();

        await button(page, "Continue").tap();
        await page.clock.runFor(WAIT_LIMIT_MS / 2);
        await expect(heading(page, HOME_TITLE)).toBeVisible();
        await page.clock.runFor(WAIT_LIMIT_MS / 2);
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await answerAndDraw(page, held);

        await expect(heading(page, LINK_TITLE)).toBeVisible();
        expect(home.restores).toBe(0);
      });
    }

    test("Back while Continue waits is not followed by going on once the wait is over", async ({
      page,
    }) => {
      await openHomeStepUnanswered(page);
      await page.clock.install();
      await button(page, "Continue").tap();

      await button(page, "Back").tap();
      await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      await page.clock.runFor(WAIT_LIMIT_MS);

      await expect(heading(page, "Welcome to Omnileaf")).toBeVisible();
    });

    test("Back while Continue waits stays on the welcome", async ({ page }) => {
      home.holdsBackups = false;
      await openHomeStepUnanswered(page);
      await button(page, "Continue").tap();

      await button(page, "Back").tap();
      await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      await answerAndDraw(page, looks);

      await expect(heading(page, "Welcome to Omnileaf")).toBeVisible();
    });

    test("Continue waits for the home folder's place when backups are known first", async ({
      page,
    }) => {
      folders.isHolding = true;
      await openHomeStep(page);

      await button(page, "Continue").tap();
      await answerAndDraw(page, looks);
      await expect(heading(page, HOME_TITLE)).toBeVisible();
      releaseEvery(folders);

      await expect(heading(page, BACKUPS_TITLE)).toBeFocused();
    });

    test("Restore the newest ignores a press that began before it was drawn", async ({
      page,
    }) => {
      await page.goto("/first-launch");
      await button(page, "Get started").tap();
      await expect(heading(page, BACKUPS_TITLE)).toBeFocused();
      const restore = button(page, "Restore the newest");
      const drawnForMs = await page.evaluate(() => performance.now());

      await handOverAtOnce(restore, { heldMs: drawnForMs });
      await expect(heading(page, BACKUPS_TITLE)).toBeVisible();
      expect(home.restores).toBe(0);

      await restore.tap();
      await expect(heading(page, LINK_TITLE)).toBeFocused();
      expect(home.restores).toBe(1);
    });
  },
);
