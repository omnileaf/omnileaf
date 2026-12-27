import type { Locator, Page } from "@playwright/test";

import type { NotificationAccess } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { HeldBackupWork } from "./held-backup-work.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";

const SAMPLE_NOW = new Date("2026-12-20T16:45:00Z");
/** Work that has run this long shows its bar. */
const LONG_MS = 2_000;
/** Work that has run this long is worth a notification. */
const WORTH_OFFERING_MS = 5_000;
const MINUTE_MS = 60_000;
const NOTIFY = "Notify me when it’s done";

function bottomOf({
  y,
  height,
}: {
  readonly y: number;
  readonly height: number;
}): number {
  return y + height;
}

/** Android's answers, before it is asked and once it is. */
const android: {
  access: NotificationAccess;
  answer: NotificationAccess;
  timesAsked: number;
} = { access: "notAsked", answer: "allowed", timesAsked: 0 };
const held = new HeldBackupWork(SAMPLE_NOW.getTime());
const sample = freshSampleLibraryOn("android", { backups: "recent" });

test.describe("while a backup is brought back", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...held.holding(sample.backend),
      notificationAccess: () => android.access,
      askForNotifications: () => {
        android.timesAsked += 1;
        android.access = android.answer;
        return android.access;
      },
    },
    timezoneId: "UTC",
    locale: "en-GB",
  });

  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Backups are on Android phones only");
    android.access = "notAsked";
    android.answer = "allowed";
    android.timesAsked = 0;
    sample.startAfresh();
    held.follow(page);
    await serveSampleArt(page);
    await page.clock.setFixedTime(SAMPLE_NOW);
    await page.goto("/settings/backups");
  });

  test.afterEach(() => {
    held.release();
  });

  const block = (page: Page): Locator =>
    page.getByRole("region", { name: "Last backup" });

  const firstRecent = (page: Page): Locator =>
    page.getByRole("region", { name: "Recent" }).getByRole("listitem").first();

  const notify = (within: Page | Locator): Locator =>
    within.getByRole("button", { name: NOTIFY });

  const restoreButton = (page: Page): Locator =>
    page.getByRole("button", { name: "Restore…" });

  async function chooseAFile(page: Page): Promise<void> {
    await restoreButton(page).tap();
    await held.asked("chooseBackup");
  }

  async function restoring(page: Page): Promise<Locator> {
    await chooseAFile(page);
    await held.finish("chooseBackup");
    return confirmRestore(page);
  }

  async function confirmRestore(page: Page): Promise<Locator> {
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Restore", exact: true }).tap();
    await held.asked("restoreBackup");
    held.work.reach("restoring", "restoring");
    await expect(
      dialog.getByRole("button", { name: "Restoring…" }),
    ).toBeVisible();
    return dialog;
  }

  test("offers a notification once a file has been fetched for five seconds, however long its picker was open, and asks Android only when tapped", async ({
    page,
  }) => {
    await chooseAFile(page);
    await page.clock.fastForward(MINUTE_MS);
    const whilePicking = await notify(page).count();
    held.work.reach("gettingFile", "gettingFile");
    await page.clock.fastForward(LONG_MS);
    await expect(block(page).getByRole("progressbar")).toBeVisible();
    const atFirst = await notify(page).count();
    await page.clock.fastForward(WORTH_OFFERING_MS - LONG_MS);
    await expect(notify(block(page))).toBeVisible();
    const askedBefore = android.timesAsked;

    await notify(block(page)).tap();

    await expect(notify(page)).toHaveCount(0);
    expect({
      whilePicking,
      atFirst,
      askedBefore,
      asked: android.timesAsked,
    }).toEqual({ whilePicking: 0, atFirst: 0, askedBefore: 0, asked: 1 });
  });

  test("offers it in the dialog of a restore, and never again after Don't allow", async ({
    page,
  }) => {
    android.answer = "notAllowed";
    const dialog = await restoring(page);
    await page.clock.fastForward(WORTH_OFFERING_MS);

    await notify(dialog).tap();
    await expect(notify(dialog)).toHaveCount(0);
    await held.finish("restoreBackup");
    await expect(dialog).toHaveCount(0);

    await restoring(page);
    await page.clock.fastForward(WORTH_OFFERING_MS);
    await expect(dialog.getByRole("progressbar")).toBeVisible();
    await expect(notify(page)).toHaveCount(0);
    expect(android.timesAsked).toBe(1);
  });

  test("offers it once, beside the Cancel of a backup fetched from Recent", async ({
    page,
  }) => {
    const row = firstRecent(page);
    await row.getByRole("button").first().tap();
    await held.asked("chooseRecentBackup");

    await page.clock.fastForward(WORTH_OFFERING_MS);

    await expect(notify(row)).toBeVisible();
    await expect(notify(page)).toHaveCount(1);
    await expect(row.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  test("stands eight pixels from what follows it, in the page and in the dialog", async ({
    page,
  }) => {
    await chooseAFile(page);
    held.work.reach("gettingFile", "gettingFile");
    await page.clock.fastForward(WORTH_OFFERING_MS);
    await expect(notify(block(page))).toBeVisible();
    const inPage =
      bottomOf(await boxOf(block(page))) -
      bottomOf(await boxOf(notify(block(page))));
    await held.finish("chooseBackup");
    const dialog = await confirmRestore(page);
    await page.clock.fastForward(WORTH_OFFERING_MS);
    await expect(notify(dialog)).toBeVisible();
    await settle(dialog);
    const body = dialog.getByText(/^This replaces your progress/u);
    const inDialog =
      (await boxOf(body)).y - bottomOf(await boxOf(notify(dialog)));

    expect({ inPage, inDialog }).toEqual({ inPage: 8, inDialog: 8 });
  });

  for (const access of ["allowed", "notAllowed"] as const) {
    test(`offers nothing when Android's answer is already ${access}`, async ({
      page,
    }) => {
      android.access = access;
      await chooseAFile(page);
      held.work.reach("gettingFile", "gettingFile");

      await page.clock.fastForward(MINUTE_MS);

      await expect(block(page).getByRole("progressbar")).toBeVisible();
      await expect(notify(page)).toHaveCount(0);
    });
  }

  test.describe("at the largest text on a small phone", () => {
    test.use({ viewport: { width: 320, height: 640 } });

    test("keeps the button inside the dialog, where a scroll reaches it", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.reload();
      const dialog = await restoring(page);
      await page.clock.fastForward(WORTH_OFFERING_MS);
      await settle(dialog);

      await notify(dialog).scrollIntoViewIfNeeded();

      await expect(notify(dialog)).toBeInViewport({ ratio: 1 });
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
});
