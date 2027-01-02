import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, settle, test, tokenColour } from "./fixtures.ts";
import { HeldBackupWork } from "./held-backup-work.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";

const SAMPLE_NOW = new Date("2026-12-20T16:45:00Z");
/** Work that has run this long shows its bar. */
const LONG_MS = 2_000;
const MEBIBYTE = 1024 * 1024;
const LISTED = 50 * MEBIBYTE;
const FORTY_TWO_PERCENT = 21 * MEBIBYTE;

function sampleAtWork(asked: Readonly<Record<string, string>>): HeldBackupWork {
  const held = new HeldBackupWork(SAMPLE_NOW.getTime());
  const sample = freshSampleLibraryOn("android", asked);
  test.use({
    backend: held.holding(sample.backend),
    timezoneId: "UTC",
    locale: "en-GB",
  });
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Backups are on Android phones only");
    sample.startAfresh();
    held.follow(page);
    await serveSampleArt(page);
    await page.clock.setFixedTime(SAMPLE_NOW);
  });
  test.afterEach(() => {
    held.release();
  });
  return held;
}

function button(within: Page | Locator, name: string): Locator {
  return within.getByRole("button", { name, exact: true });
}

function bar(within: Page | Locator, name: string): Locator {
  return within.getByRole("progressbar", { name, exact: true });
}

function statusBlock(page: Page): Locator {
  return page.getByRole("region", { name: "Last backup" });
}

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

async function openBackups(page: Page): Promise<void> {
  await page.goto("/settings/backups");
  await expect(heading(page, "Backups")).toBeVisible();
  await expect(statusBlock(page)).toBeVisible();
}

async function workOn(page: Page): Promise<void> {
  await page.clock.fastForward(LONG_MS);
}

async function preview(page: Page, title: string): Promise<Locator> {
  const dialog = page.getByRole("alertdialog", { name: title });
  await expect(dialog).toBeVisible();
  await settle(dialog);
  return dialog;
}

/** Notes everything the page's status lines say from now on, answering how to read it. */
async function listenToStatus(page: Page): Promise<() => Promise<string[]>> {
  const said = await page.evaluateHandle(() => {
    const heard: string[] = [];
    new MutationObserver(() => {
      heard.push(
        ...[...document.querySelectorAll("[role=status]")].map(
          ({ textContent }) => textContent.trim(),
        ),
      );
    }).observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return heard;
  });
  return () => said.evaluate((heard) => heard);
}

test.describe(
  "backup work that runs long on an Android phone",
  { tag: "@native" },
  () => {
    test.describe("in Settings › Backups", () => {
      const held = sampleAtWork({ backups: "recent" });

      async function chooseAFile(page: Page): Promise<void> {
        await openBackups(page);
        await button(page, "Restore…").tap();
        await held.asked("chooseBackup");
        held.work.reach("gettingFile", "gettingFile");
        await workOn(page);
        await expect(
          bar(statusBlock(page), "Getting the backup"),
        ).toBeVisible();
      }

      async function chooseTheBackup(page: Page): Promise<Locator> {
        await openBackups(page);
        await button(page, "Restore…").tap();
        await held.finish("chooseBackup");
        return preview(page, "Restore this backup?");
      }

      async function backUp(page: Page): Promise<void> {
        await openBackups(page);
        await button(page, "Back up now").tap();
        await held.asked("backUpNow");
        await workOn(page);
      }

      test("says a file is being fetched, fills only with bytes of a size that holds, and keeps Cancel while it checks it", async ({
        page,
      }) => {
        await chooseAFile(page);
        const status = statusBlock(page);
        const fetching = bar(status, "Getting the backup");

        await expect(status).toContainText("Getting the backup…");
        await expect(fetching).not.toHaveAttribute("aria-valuenow");
        await expect(button(status, "Cancel")).toBeVisible();
        await expect(button(page, "Restore…")).toHaveAttribute(
          "aria-busy",
          "true",
        );
        held.work.arrive(FORTY_TWO_PERCENT, LISTED);
        await expect(fetching).toHaveAttribute("aria-valuenow", "42");
        await expect(status).not.toContainText("42");
        held.work.arrive(LISTED + 1, LISTED);
        await expect(fetching).not.toHaveAttribute("aria-valuenow");
        await button(status, "Cancel").focus();
        held.work.reach("gettingFile", "checking");
        await expect(bar(status, "Checking")).toBeVisible();
        await expect(status).toContainText("Checking…");
        await expect(button(status, "Cancel")).toBeFocused();

        await held.finish("chooseBackup");
        await preview(page, "Restore this backup?");
        await expect(status.getByRole("progressbar")).toHaveCount(0);
      });

      for (const [moment, stage] of [
        ["as it arrives", "gettingFile"],
        ["as it is checked", "checking"],
      ] as const) {
        test(`Cancel gives the file up ${moment}, says nothing, and a late answer opens nothing`, async ({
          page,
        }) => {
          await chooseAFile(page);
          held.work.reach("gettingFile", stage);
          const status = statusBlock(page);

          await button(status, "Cancel").tap();

          await expect(status.getByRole("progressbar")).toHaveCount(0);
          await expect(button(page, "Restore…")).toBeEnabled();
          await expect(button(page, "Restore…")).not.toHaveAttribute(
            "aria-busy",
          );
          await expect(button(page, "Restore…")).toBeFocused();
          await held.finish("chooseBackup");
          await button(page, "Restore…").tap();
          await held.asked("chooseBackup");
          await expect(page.getByRole("alertdialog")).toHaveCount(0);
          await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
        });
      }

      test("a backup from Recent is fetched in its own row", async ({
        page,
      }) => {
        await openBackups(page);
        const row = page
          .getByRole("region", { name: "Recent" })
          .getByRole("listitem")
          .first();
        const backup = row.getByRole("button", { name: /^Today, 14:02/ });

        await backup.tap();
        await expect(backup).toHaveAttribute("aria-busy", "true");
        await workOn(page);

        await expect(bar(row, "Getting the backup")).toBeVisible();
        await expect(backup).toContainText("Getting the backup…");
        await expect(statusBlock(page).getByRole("progressbar")).toHaveCount(0);
        await expect(button(page, "Restore…")).not.toHaveAttribute("aria-busy");
        await button(row, "Cancel").tap();
        await expect(row.getByRole("progressbar")).toHaveCount(0);
        await expect(backup).not.toHaveAttribute("aria-busy");
        await expect(backup).toBeFocused();

        await backup.tap();
        await workOn(page);
        await button(row, "Cancel").focus();
        held.work.reach("gettingFile", "checking");
        await expect(bar(row, "Checking")).toBeVisible();
        await expect(button(row, "Cancel")).toBeFocused();
      });

      test("a restore says a copy is kept first, then keeps its bar in place with no way to cancel", async ({
        page,
      }) => {
        const dialog = await chooseTheBackup(page);
        await button(dialog, "Restore").tap();
        await held.asked("restoreBackup");
        held.work.reach("restoring", "keepingCopy");
        await workOn(page);

        const keeping = bar(dialog, "Keeping a copy first");
        await expect(keeping).toBeVisible();
        const before = await boxOf(keeping);
        held.work.reach("restoring", "restoring");
        const restoring = bar(dialog, "Restoring");
        await expect(restoring).toBeVisible();

        expect((await boxOf(restoring)).y).toBe(before.y);
        await expect(button(dialog, "Restoring…")).toHaveAttribute(
          "aria-busy",
          "true",
        );
        await expect(button(dialog, "Cancel")).toHaveAttribute(
          "aria-disabled",
          "true",
        );
        await expect(
          statusBlock(page).getByRole("progressbar", { includeHidden: true }),
        ).toHaveCount(0);
      });

      test("a restore in a low window scrolls inside its dialog, never the dialog itself", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 320, height: 280 });
        const dialog = await chooseTheBackup(page);
        await button(dialog, "Restore").tap();
        await held.asked("restoreBackup");
        held.work.reach("restoring", "restoring");
        await workOn(page);
        await expect(bar(dialog, "Restoring")).toBeVisible();

        const hidden = await dialog.evaluate(
          ({ scrollHeight, clientHeight }) => scrollHeight - clientHeight,
        );

        expect(hidden).toBe(0);
      });

      test("an Undo from Before restoring names itself on its button", async ({
        page,
      }) => {
        const restore = await chooseTheBackup(page);
        await button(restore, "Restore").tap();
        await held.finish("restoreBackup");
        await page
          .getByRole("region", { name: "Recent" })
          .getByRole("button", { name: /Before restoring/u })
          .tap();
        await held.finish("chooseRecentBackup");
        const undo = await preview(page, "Undo the restore?");

        await button(undo, "Undo").tap();
        await held.asked("restoreBackup");
        await workOn(page);

        await expect(bar(undo, "Undoing")).toBeVisible();
        await expect(button(undo, "Undoing…")).toHaveAttribute(
          "aria-busy",
          "true",
        );
      });

      test("a backup and a fetch each have their own bar, and only the fetch has Cancel", async ({
        page,
      }) => {
        await backUp(page);
        const status = statusBlock(page);
        await expect(bar(status, "Backing up")).toBeVisible();
        await expect(status).toContainText("Backing up…");
        await expect(button(status, "Cancel")).toHaveCount(0);

        await button(page, "Restore…").tap();
        await held.asked("chooseBackup");
        held.work.reach("gettingFile", "gettingFile");
        await workOn(page);

        await expect(status.getByRole("progressbar")).toHaveCount(2);
        const [backingUp, getting] = [
          await boxOf(bar(status, "Backing up")),
          await boxOf(bar(status, "Getting the backup")),
        ];
        expect(backingUp.y).toBeLessThan(getting.y);
        await expect(button(status, "Cancel")).toHaveCount(1);
        await button(status, "Cancel").tap();
        await expect(status.getByRole("progressbar")).toHaveCount(1);
        await expect(bar(status, "Backing up")).toBeVisible();
      });

      test("Cancel keeps the focus when a backup beside the fetch ends", async ({
        page,
      }) => {
        await backUp(page);
        const status = statusBlock(page);
        await button(page, "Restore…").tap();
        await held.asked("chooseBackup");
        held.work.reach("gettingFile", "gettingFile");
        await workOn(page);
        await button(status, "Cancel").focus();

        await held.finish("backUpNow");

        await expect(status.getByRole("progressbar")).toHaveCount(1);
        await expect(button(status, "Cancel")).toBeFocused();
      });

      test("an Undo tapped during a fetch is named above it, and Cancel hands the focus on", async ({
        page,
      }) => {
        const dialog = await chooseTheBackup(page);
        await button(dialog, "Restore").tap();
        await held.finish("restoreBackup");
        await expect(button(page, "Undo")).toBeVisible();
        const status = statusBlock(page);
        await button(page, "Restore…").tap();
        await held.asked("chooseBackup");
        held.work.reach("gettingFile", "gettingFile");
        await workOn(page);
        await button(page, "Undo").tap();
        await held.asked("undoRestore");
        await workOn(page);

        await expect(status).toContainText("Undoing…");
        const [undoing, getting] = [
          await boxOf(bar(status, "Undoing")),
          await boxOf(bar(status, "Getting the backup")),
        ];
        expect(undoing.y).toBeLessThan(getting.y);
        await expect(button(page, "Restore…")).toBeDisabled();
        await button(status, "Cancel").focus();
        await button(status, "Cancel").press("Enter");

        await expect(bar(status, "Getting the backup")).toHaveCount(0);
        await expect(bar(status, "Undoing")).toBeVisible();
        await expect(
          page.getByRole("switch", { name: "Automatic backups" }),
        ).toBeFocused();
      });

      test("a page opened while a backup runs shows it at once", async ({
        page,
      }) => {
        await backUp(page);
        await expect(bar(statusBlock(page), "Backing up")).toBeVisible();
        await page.clock.setFixedTime(SAMPLE_NOW.getTime() + LONG_MS);

        await page.reload();

        await expect(bar(statusBlock(page), "Backing up")).toBeVisible();
        await expect(button(page, "Backing up…")).toBeVisible();
      });

      for (const [begun, words, name] of [
        ["undoRestore", "Undoing…", "Undoing"],
        ["restoreBackup", "Restoring…", "Restoring"],
      ] as const) {
        test(`a page opened after ${begun} says ${words} and turns off what would start other work`, async ({
          page,
          backend,
        }) => {
          void (begun === "undoRestore"
            ? backend.undoRestore({
                id: { place: "homeBackups", file: "one" },
                digest: "one",
              })
            : backend.restoreBackup("from an earlier run"));
          await page.clock.setFixedTime(SAMPLE_NOW.getTime() + LONG_MS);
          await openBackups(page);
          const status = statusBlock(page);

          await expect(bar(status, name)).toBeVisible();
          await expect(status).toContainText(words);
          for (const other of [
            button(page, "Back up now"),
            button(page, "Restore…"),
            button(page, "Save a copy…"),
            page.getByRole("button", { name: /^Today, 14:02/ }),
          ]) {
            await expect(other).toBeDisabled();
          }
          const saveCopy = button(page, "Save a copy…");
          await expect(saveCopy).toHaveCSS("opacity", "1");
          await expect(saveCopy.locator("[data-icon]")).toHaveCSS(
            "opacity",
            "0.38",
          );
          await expect(saveCopy.locator("[data-slot=item-content]")).toHaveCSS(
            "opacity",
            "0.3",
          );
          await expect(
            page.getByRole("switch", { name: "Automatic backups" }),
          ).toBeEnabled();

          await held.finish(begun);
          await expect(button(page, "Restore…")).toBeEnabled();
          await expect(status.getByRole("progressbar")).toHaveCount(0);
        });
      }

      test("a copy being saved shows its bar over the sheet's buttons", async ({
        page,
      }) => {
        await openBackups(page);
        await button(page, "Save a copy…").tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);
        await button(sheet, "Save…").tap();
        await held.asked("saveBackupCopy");
        await workOn(page);
        await expect(sheet.getByRole("progressbar")).toHaveCount(0);
        held.work.reach("savingCopy", "saving");
        await workOn(page);

        const saving = bar(sheet, "Saving");
        await expect(saving).toBeVisible();
        const busy = button(sheet, "Saving…");
        const line = await boxOf(saving);
        expect((await boxOf(busy)).y - (line.y + line.height)).toBeCloseTo(
          16,
          0,
        );
        await held.finish("saveBackupCopy");
        await expect(sheet).toBeHidden();
      });

      test("Screenshot mode changes none of the words", async ({ page }) => {
        await openBackups(page);
        await turnOnScreenshotMode(page);
        await page
          .getByRole("region", { name: "Recent" })
          .getByRole("listitem")
          .first()
          .getByRole("button")
          .tap();
        await workOn(page);

        await expect(
          page.getByRole("button", { name: /Getting the backup…/ }),
        ).toBeVisible();
      });
    });

    test.describe("at first launch, from a file", () => {
      const held = sampleAtWork({ launch: "first" });

      async function chooseAFile(page: Page): Promise<void> {
        await page.goto("/first-launch");
        await button(page, "I’ve used Omnileaf before").tap();
        await page
          .getByRole("button", { name: /^Restore a backup file/ })
          .tap();
        await held.asked("chooseBackup");
        held.work.reach("gettingFile", "gettingFile");
      }

      test("Welcome back says a file is being fetched, and Cancel leaves the step as it was", async ({
        page,
      }) => {
        await chooseAFile(page);
        await workOn(page);
        const row = page.getByRole("button", {
          name: /^Restore a backup file/,
        });

        await expect(bar(page, "Getting the backup")).toBeVisible();
        await expect(row).toContainText("Getting the backup…");
        await expect(row.locator("[data-slot=spinner]")).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-progress-fill"),
        );
        await button(page, "Cancel").tap();

        await expect(page.getByRole("progressbar")).toHaveCount(0);
        await expect(row).not.toContainText("Getting the backup…");
        await expect(row).toBeFocused();
        await expect(heading(page, "Welcome back")).toBeVisible();
      });

      test("Your backup fetches another file with Restore off, then restores under a bar", async ({
        page,
      }) => {
        await chooseAFile(page);
        await held.finish("chooseBackup");
        await expect(heading(page, "Your backup")).toBeFocused();
        await button(page, "Choose another file").tap();
        await held.asked("chooseBackup");
        held.work.arrive(FORTY_TWO_PERCENT, LISTED);
        await workOn(page);

        await expect(bar(page, "Getting the backup")).toHaveAttribute(
          "aria-valuenow",
          "42",
        );
        await expect(page.getByRole("main")).toContainText(
          "Getting the backup…",
        );
        await expect(button(page, "Restore")).toBeDisabled();
        await button(page, "Cancel").tap();
        await expect(page.getByRole("progressbar")).toHaveCount(0);
        await expect(button(page, "Choose another file")).toBeFocused();

        await button(page, "Restore").tap();
        await held.asked("restoreBackup");
        await workOn(page);
        await expect(bar(page, "Restoring")).toBeVisible();
        await expect(button(page, "Restoring…")).toBeVisible();
        await expect(button(page, "Cancel")).toHaveCount(0);
      });
    });

    test.describe("at first launch, from the home folder", () => {
      const held = sampleAtWork({ launch: "first", home: "backups" });

      test("restoring the newest keeps one bar in place from the file to the end, with no Cancel", async ({
        page,
      }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();
        await held.asked("chooseHomeBackup");
        await workOn(page);

        const getting = bar(page, "Getting the backup");
        await expect(getting).toBeVisible();
        await expect(page.getByRole("main")).toContainText(
          "Getting the backup…",
        );
        await expect(button(page, "Cancel")).toHaveCount(0);
        const before = await boxOf(getting);
        await held.finish("chooseHomeBackup");
        await held.asked("restoreBackup");

        const restoring = bar(page, "Restoring");
        await expect(restoring).toBeVisible();
        expect((await boxOf(restoring)).y).toBe(before.y);
        await expect(page.getByText("Getting the backup…")).toHaveCount(0);
        await held.finish("restoreBackup");
        await expect(
          heading(page, "Already have comics or books?"),
        ).toBeFocused();
      });
    });

    test.describe("after the app was closed during a restore", () => {
      const held = sampleAtWork({ backups: "recent" });

      for (const [kind, told] of [
        [
          { kind: "restoring", source: { kind: "file" }, previewed: null },
          "The restore didn’t finish. Nothing changed.",
        ],
        [
          { kind: "undoing", previewed: null },
          "The undo didn’t finish. Nothing changed.",
        ],
      ] as const) {
        test(`the Library says once: ${told}`, async ({ page }) => {
          held.work.leave(kind, { kind: "notFinished" });
          await page.goto("/");
          const notice = page
            .locator("[data-sonner-toast]")
            .filter({ hasText: told });

          await expect(notice).toBeVisible();

          await page.goto("/settings");
          await expect(heading(page, "Settings")).toBeVisible();
          await expect(notice).toHaveCount(0);
        });
      }
    });

    test.describe("after the app was closed during a first launch's restore", () => {
      const held = sampleAtWork({ launch: "first" });

      test("setup opens on its first step and says why, over the buttons", async ({
        page,
      }) => {
        held.work.leave(
          { kind: "restoring", source: { kind: "file" }, previewed: null },
          { kind: "notFinished" },
        );
        await page.goto("/first-launch");
        const notice = page
          .locator("[data-sonner-toast]")
          .filter({ hasText: "The restore didn’t finish. Nothing changed." });

        await expect(notice).toBeVisible();
        await settle(notice);

        const told = await boxOf(notice);
        const start = await boxOf(button(page, "Get started"));
        expect(told.y + told.height).toBeLessThanOrEqual(start.y);
      });
    });

    for (const [restore, ending] of [
      ["damaged", "none of them opens"],
      ["password", "it needs its password"],
    ] as const) {
      test.describe(`at first launch, from the home folder, when ${ending}`, () => {
        const held = sampleAtWork({
          launch: "first",
          home: "backups",
          restore,
        });

        test("nothing says that a restore runs", async ({ page }) => {
          await page.goto("/first-launch");
          await button(page, "Get started").tap();
          await button(page, "Restore the newest").tap();
          await held.asked("chooseHomeBackup");
          await workOn(page);
          await expect(bar(page, "Getting the backup")).toBeVisible();
          const said = await listenToStatus(page);

          await held.finish("chooseHomeBackup");
          await expect(
            restore === "password"
              ? page.getByRole("dialog", {
                  name: "This backup has a password",
                })
              : button(page, "Choose a file"),
          ).toBeVisible();

          expect(await said()).not.toContain("Restoring…");
        });
      });
    }
  },
);
