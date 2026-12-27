import type { Locator, Page } from "@playwright/test";

import type { NotificationAccess } from "../../src/lib/ipc/bindings.ts";
import { FakeBackupWork } from "../../src/lib/ipc/fake-backup-work.ts";
import {
  DEFAULT_AUTOMATIC_BACKUPS,
  sampleBackupCommands,
} from "../../src/lib/sample-library/sample-backups.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const WORK_LASTS_MS = 60_000;
const NOTIFY = "Notify me when it’s done";

/** Android's answers, before it is asked and once it is, and the work held until each step is let through. */
const android: {
  access: NotificationAccess;
  answer: NotificationAccess;
  timesAsked: number;
} = { access: "notAsked", answer: "allowed", timesAsked: 0 };
const held: (() => void)[] = [];
const shown: { page?: Page } = {};
let work = new FakeBackupWork();

const freshSample = () =>
  sampleBackupCommands({
    state: "recent",
    restore: "succeeds",
    undo: "succeeds",
    backUpNow: "written",
    copy: "saved",
    hidesAdult: () => false,
    restoreCommitted: () => undefined,
  });
let sample = freshSample();

const waiting =
  <Asked extends unknown[], Answer>(command: (...asked: Asked) => Answer) =>
  async (...asked: Asked): Promise<Awaited<Answer>> => {
    await new Promise<void>((letThrough) => {
      held.push(letThrough);
    });
    return await command(...asked);
  };

const tracked = () =>
  work.tracking({
    ...sample.commands,
    chooseRecentBackup: waiting(sample.commands.chooseRecentBackup),
    restoreBackup: waiting(sample.commands.restoreBackup),
  });

test.describe("while a backup is brought back", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...sampleLibraryOn("android"),
      automaticBackups: () => sample.status(DEFAULT_AUTOMATIC_BACKUPS),
      recentBackups: () => sample.commands.recentBackups(),
      chooseRecentBackup: (id) => tracked().chooseRecentBackup(id),
      restoreBackup: (handle) => tracked().restoreBackup(handle),
      backupWork: () => work.commands.backupWork(),
      takeBackupResult: (id) => work.commands.takeBackupResult(id),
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
    held.length = 0;
    sample = freshSample();
    shown.page = page;
    work = new FakeBackupWork(async (list) => {
      if (shown.page !== undefined) {
        await emitFakeEvent(shown.page, "backup-work-changed", list).catch(
          () => undefined,
        );
      }
    });
    await serveSampleArt(page);
    await page.clock.install();
    await page.goto("/settings/backups");
  });

  test.afterEach(() => {
    delete shown.page;
    for (const letThrough of held.splice(0)) {
      letThrough();
    }
  });

  const block = (page: Page): Locator =>
    page.getByRole("region", { name: "Last backup" });

  const notify = (within: Locator): Locator =>
    within.getByRole("button", { name: NOTIFY });

  async function letThrough(): Promise<void> {
    await expect.poll(() => held.length).toBe(1);
    held.shift()?.();
  }

  async function fetchFromRecent(page: Page): Promise<void> {
    await page.locator("[data-backup-at]").getByRole("button").last().tap();
    await expect.poll(() => held.length).toBe(1);
    await expect(
      page.getByRole("button", { name: "Restore…" }),
    ).toHaveAttribute("aria-busy", "true");
  }

  async function restoring(page: Page): Promise<Locator> {
    await fetchFromRecent(page);
    await letThrough();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Restore" }).tap();
    await expect(
      dialog.getByRole("button", { name: "Restoring…" }),
    ).toBeVisible();
    return dialog;
  }

  test("offers a notification once a backup has been fetched for five seconds, and asks Android only when tapped", async ({
    page,
  }) => {
    await fetchFromRecent(page);
    await page.clock.fastForward(WORK_LASTS_MS);
    await expect(notify(block(page))).toBeVisible();
    expect(android.timesAsked).toBe(0);

    await notify(block(page)).tap();

    await expect(notify(block(page))).toHaveCount(0);
    expect(android.timesAsked).toBe(1);
  });

  test("offers it in the dialog of a restore, and never again after Don't allow", async ({
    page,
  }) => {
    android.answer = "notAllowed";
    const dialog = await restoring(page);
    await page.clock.fastForward(WORK_LASTS_MS);

    await notify(dialog).tap();
    await expect(notify(dialog)).toHaveCount(0);
    await letThrough();
    await expect(dialog).toHaveCount(0);

    await restoring(page);
    await page.clock.fastForward(WORK_LASTS_MS);
    await expect(notify(page.locator("body"))).toHaveCount(0);
    expect(android.timesAsked).toBe(1);
  });

  for (const access of ["allowed", "notAllowed"] as const) {
    test(`offers nothing when Android's answer is already ${access}`, async ({
      page,
    }) => {
      android.access = access;
      await fetchFromRecent(page);

      await page.clock.fastForward(WORK_LASTS_MS);

      await expect(notify(page.locator("body"))).toHaveCount(0);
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
      await page.clock.fastForward(WORK_LASTS_MS);
      await settle(dialog);

      await notify(dialog).scrollIntoViewIfNeeded();

      await expect(notify(dialog)).toBeInViewport({ ratio: 1 });
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
});
