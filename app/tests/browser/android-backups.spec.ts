import type { Locator, Page } from "@playwright/test";

import type { FolderToLink } from "../../src/lib/ipc/bindings.ts";
import { FakeBackupWork } from "../../src/lib/ipc/fake-backup-work.ts";
import { FakeFolderScans } from "../../src/lib/ipc/fake-folder-scans.ts";
import {
  type BackupState,
  DEFAULT_AUTOMATIC_BACKUPS,
  sampleBackupCommands,
} from "../../src/lib/sample-library/sample-backups.ts";
import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";
import {
  CommandFailure,
  commandsAsked,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import { boxOf, expect, settle, test, tokenColour } from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import {
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { pressBack } from "./shell-backs.ts";

const NOTICE_WINDOW_MS = 5_000;
const SAMPLE_NOW = new Date("2026-12-20T16:45:00Z");
const THREE_DAYS_LATER = new Date("2026-12-22T16:45:00Z");

function backups(page: Page): Promise<void> {
  return page.goto("/settings/backups").then(async () => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Backups" }),
    ).toBeVisible();
  });
}

const BUTTON_BAR = 48;

/** Stands in for the room Android gives its system bar. */
async function setSystemBar(page: Page, height: number): Promise<void> {
  await page.evaluate((room) => {
    document.documentElement.style.setProperty(
      "--spacing-safe-bottom",
      `${String(room)}px`,
    );
  }, height);
}

function windowHeight(page: Page): number {
  return page.viewportSize()?.height ?? 0;
}

function selectedTextOf(field: Locator): Promise<string | undefined> {
  return field.evaluate((element) =>
    element instanceof HTMLInputElement
      ? element.value.slice(
          element.selectionStart ?? 0,
          element.selectionEnd ?? 0,
        )
      : undefined,
  );
}

const CHOSEN_FOLDER = "Internal storage › Documents › Backups";

function statusBlock(page: Page): Locator {
  return page.getByRole("region", { name: "Last backup" });
}

function folderRow(page: Page, folder: string): Locator {
  return page.getByRole("button", { name: `Folder ${folder}`, exact: true });
}

function notice(page: Page, title: string): Locator {
  return page.getByRole("listitem").filter({ hasText: title });
}

function sampleWith(
  asked: Readonly<Record<string, string>> = {},
  adapt: (backend: FakeBackend) => FakeBackend = (backend) => backend,
) {
  const sample = freshSampleLibraryOn("android", asked);
  test.use({
    backend: adapt(sample.backend),
    timezoneId: "UTC",
    locale: "en-GB",
  });
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Backups are on Android phones only");
    sample.startAfresh();
    await serveSampleArt(page);
    await page.clock.setFixedTime(SAMPLE_NOW);
  });
  return sample;
}

/** The sample with its backup work told to the page as the core tells it, each backup held until it is let through. */
function sampleHoldingBackups(state: BackupState) {
  const held: (() => void)[] = [];
  const shown: { page?: Page } = {};
  const fresh = () =>
    sampleBackupCommands({
      state,
      restore: "succeeds",
      undo: "succeeds",
      backUpNow: "written",
      copy: "saved",
      hidesAdult: () => false,
      restoreCommitted: () => undefined,
    });
  let kept = fresh();
  let work = new FakeBackupWork();
  const tracked = () =>
    work.tracking({
      ...kept.commands,
      backUpNow: async () => {
        await new Promise<void>((letThrough) => {
          held.push(letThrough);
        });
        return kept.commands.backUpNow();
      },
    });
  sampleWith({}, (backend) => ({
    ...backend,
    automaticBackups: () => kept.status(DEFAULT_AUTOMATIC_BACKUPS),
    recentBackups: () => kept.commands.recentBackups(),
    backUpNow: () => tracked().backUpNow(),
    chooseBackupsFolder: () => tracked().chooseBackupsFolder(),
    backupWork: () => work.commands.backupWork(),
    takeBackupResult: (id) => work.commands.takeBackupResult(id),
  }));
  test.beforeEach(({ page }) => {
    held.length = 0;
    shown.page = page;
    kept = fresh();
    work = new FakeBackupWork(async (list) => {
      if (shown.page !== undefined) {
        await emitFakeEvent(shown.page, "backup-work-changed", list).catch(
          () => undefined,
        );
      }
    });
  });
  test.afterEach(() => {
    delete shown.page;
    for (const letThrough of held.splice(0)) {
      letThrough();
    }
  });
  return {
    finishBackup: async (): Promise<void> => {
      await expect.poll(() => held.length).toBe(1);
      held.shift()?.();
    },
  };
}

test.describe(
  "Settings › Backups on an Android phone",
  { tag: "@native" },
  () => {
    test.describe("with recent backups", () => {
      sampleWith({ backups: "recent" });

      test("lists Backups between Privacy and security and Storage, with the last backup", async ({
        page,
      }) => {
        await page.goto("/settings");

        const rows = page
          .getByRole("list", { name: "Data and privacy" })
          .getByRole("link");
        await expect(rows).toHaveText([
          /Privacy and security/,
          /^\s*Backups\s+Last backup today, 14:02\s*$/u,
          /Storage/,
          /Advanced/,
        ]);
        await rows.nth(1).tap();
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();
      });

      test("backs up by hand and says so", async ({ page }) => {
        await backups(page);

        const recent = page.getByRole("region", { name: "Recent" });
        await expect(
          recent.getByRole("button", { name: /^Today, 16:02/ }),
        ).toHaveCount(0);

        await page.getByRole("button", { name: "Back up now" }).tap();

        await expect(notice(page, "Backed up")).toBeVisible();
        await expect(page.locator("[data-backup-status]")).toContainText(
          "Today, 16:02",
        );
        await expect(
          recent.getByRole("button", { name: /^Today, 16:02/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();
      });

      test("chooses how often and how many to keep, each from a dialog only Cancel closes otherwise", async ({
        page,
      }) => {
        await backups(page);

        await page.getByRole("button", { name: /^How often/ }).tap();
        const dialog = page.getByRole("dialog", { name: "How often" });
        await expect(dialog.getByRole("radio")).toHaveText([
          "Every 6 hours",
          "Every 12 hours",
          "Every day",
          "Every week",
        ]);
        await dialog.getByRole("radio", { name: "Every week" }).tap();
        await expect(dialog).toBeHidden();
        await expect(
          page.getByRole("button", { name: /^How often/ }),
        ).toContainText("Every week");

        await page.getByRole("button", { name: /^Keep/ }).tap();
        await page
          .getByRole("dialog", { name: "Keep" })
          .getByRole("button", {
            name: "Cancel",
          })
          .tap();
        await expect(page.getByRole("button", { name: /^Keep/ })).toContainText(
          "Last 7",
        );
      });

      test("dims How often and Keep while automatic backups are off", async ({
        page,
      }) => {
        await backups(page);

        await page.getByRole("switch", { name: "Automatic backups" }).tap();

        await expect(
          page.getByRole("button", { name: /^How often/ }),
        ).toBeDisabled();
        await expect(
          page.getByRole("button", { name: /^Keep/ }),
        ).toBeDisabled();
        await page.goto("/settings");
        await expect(
          page.getByRole("link", { name: "Backups Backups are off" }),
        ).toBeVisible();
      });

      test("saves a copy with a password once both fields agree", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);

        await sheet.getByLabel("Password (optional)").fill("harbour-gate");
        await sheet.getByLabel("Confirm password").fill("harbor-gate");
        await expect(sheet.getByText("Passwords don’t match.")).toBeVisible();
        await expect(
          sheet.getByRole("button", { name: "Save…" }),
        ).toHaveAttribute("aria-disabled", "true");
        await sheet.getByLabel("Confirm password").fill("harbour-gate");
        await sheet.getByRole("button", { name: "Save…" }).tap();

        await expect(sheet).toBeHidden();
        await expect(notice(page, "Saved to Drive › Backups")).toBeVisible();
      });

      test("leaves 24px between the last field's note and the buttons of Save a copy", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);
        await sheet.getByLabel("Password (optional)").fill("harbour-gate");

        const confirm = sheet.getByLabel("Confirm password");
        await expect(confirm).toBeVisible();
        await settle(sheet);
        const noteId = (await confirm.getAttribute("aria-describedby")) ?? "";
        const note = await boxOf(sheet.locator(`[id="${noteId}"]`));
        const save = await boxOf(sheet.getByRole("button", { name: "Save…" }));

        expect(save.y - (note.y + note.height)).toBeCloseTo(24, 0);
      });

      test("keeps 16px between the buttons of Save a copy and the system bar", async ({
        page,
      }) => {
        await backups(page);
        await setSystemBar(page, BUTTON_BAR);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);

        const save = await boxOf(sheet.getByRole("button", { name: "Save…" }));

        expect(windowHeight(page) - (save.y + save.height)).toBeCloseTo(
          BUTTON_BAR + 16,
          0,
        );
      });

      test("restores a backup from Recent after the one confirmation, then undoes it", async ({
        page,
      }) => {
        await backups(page);

        await page
          .getByRole("button", { name: /^Today, 14:02/ })
          .first()
          .tap();
        const preview = page.getByRole("alertdialog", {
          name: "Restore this backup?",
        });
        await expect(preview).toContainText(
          "Progress for 1,204 books · 86 bookmarks · 12 categories · 14 tags",
        );
        await expect(preview).toContainText(
          "You’ve read since then. That reading will be lost.",
        );
        await preview.getByRole("button", { name: "Restore" }).tap();

        await expect(preview).toBeHidden();
        const restored = notice(page, "Library restored");
        await expect(restored).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: /^Today, 15:02\s*Before restoring/,
          }),
        ).toBeVisible();
        await restored.getByRole("button", { name: "Undo" }).tap();
        await expect(notice(page, "Restore undone")).toBeVisible();
      });

      test("confirms Undo from a Before restoring entry in Recent", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        const recent = page.getByRole("region", { name: "Recent" });
        const safety = recent.getByRole("button", {
          name: /Before restoring/u,
        });
        await safety.tap();

        const undo = page.getByRole("alertdialog", {
          name: "Undo the restore?",
        });
        await expect(undo).toContainText("no new safety copy will be made");
        await undo.getByRole("button", { name: "Undo" }).tap();

        await expect(undo).toBeHidden();
        await expect(safety).toHaveCount(1);
      });

      test("asks Link your folders after a restore and drops each folder once linked", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();

        const card = page.getByRole("region", {
          name: "Link your folders to bring the books back",
        });
        await expect(card).toContainText("was Internal storage › Comics");
        await expect(card).toContainText("was SD card › Manga");
        await card.getByRole("button", { name: "Link Comics" }).tap();
        await expect(
          card.getByRole("button", { name: "Link Comics" }),
        ).toBeHidden();
        await expect(
          card.getByRole("button", { name: "Link Manga" }),
        ).toBeVisible();

        await card.getByRole("button", { name: "Not now" }).tap();
        await expect(card).toBeHidden();
      });

      for (const colorScheme of ["light", "dark"] as const) {
        test(`marks selected text in the soft accent, the text in its own colour, in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await backups(page);
          await page.getByRole("button", { name: "Save a copy…" }).tap();
          const field = page
            .getByRole("dialog", { name: "Save a copy" })
            .getByLabel("Password (optional)");
          const soft = await tokenColour(page, "--native-color-accent-soft");

          const marked = await field.evaluate((element) => {
            const selection = getComputedStyle(element, "::selection");
            return {
              mark: selection.backgroundColor,
              isInOwnColour:
                selection.color === getComputedStyle(element).color,
            };
          });

          expect(marked).toEqual({ mark: soft, isInOwnColour: true });
        });
      }

      test("draws Link your folders with the thin line of an outlined card", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        const card = page.getByRole("region", {
          name: "Link your folders to bring the books back",
        });
        await expect(card).toBeVisible();

        await expect(card).toHaveCSS("border-top-width", "0px");
        await expect(card).toHaveCSS("box-shadow", /0px 0px 0px 1px inset/);
        const title = await boxOf(card.getByRole("heading"));
        expect(title.y - (await boxOf(card)).y).toBeCloseTo(16, 0);
        for (const action of [
          card.getByRole("button", { name: /^Link / }).first(),
          card.getByRole("button", { name: "Not now" }),
        ]) {
          await expect(action).toHaveCSS("padding-inline", "16px");
        }
      });

      test("sets the parts of Restore this backup? 16px apart, its labels in label type", async ({
        page,
      }) => {
        await backups(page);
        await page
          .getByRole("button", { name: /^Today, 14:02/ })
          .first()
          .tap();
        const preview = page.getByRole("alertdialog", {
          name: "Restore this backup?",
        });
        await settle(preview);

        const facts = await boxOf(preview.locator("dl"));
        const replaces = await boxOf(
          preview.getByText("This replaces your progress"),
        );
        const warning = await boxOf(
          preview.getByRole("paragraph").filter({ hasText: "You’ve read" }),
        );
        expect(replaces.y - (facts.y + facts.height)).toBeCloseTo(16, 0);
        expect(warning.y - (replaces.y + replaces.height)).toBeCloseTo(16, 0);
        for (const label of ["Made", "Holds"]) {
          await expect(preview.getByText(label, { exact: true })).toHaveCSS(
            "letter-spacing",
            "0.1px",
          );
        }
      });

      test("closes a dialog, then the sheet, then the page with Back", async ({
        page,
      }) => {
        await page.goto("/settings");
        await page.getByRole("link", { name: /^Backups/ }).tap();
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();

        await page.getByRole("button", { name: "Restore…" }).tap();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await page.goBack();
        await expect(page.getByRole("alertdialog")).toBeHidden();

        await page.getByRole("button", { name: "Save a copy…" }).tap();
        await expect(
          page.getByRole("dialog", { name: "Save a copy" }),
        ).toBeVisible();
        await page.goBack();
        await expect(
          page.getByRole("dialog", { name: "Save a copy" }),
        ).toBeHidden();
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();

        await page.goBack();
        await expect(
          page.getByRole("heading", { level: 1, name: "Settings" }),
        ).toBeVisible();
      });
    });

    test.describe("folders put off after a restore", () => {
      const pickedFrom: (FolderToLink | null)[] = [];
      sampleWith({}, (backend) => ({
        ...backend,
        addLibraryFolder: (kept, linkedBefore) => {
          pickedFrom.push(linkedBefore);
          return backend.addLibraryFolder(kept, linkedBefore);
        },
      }));
      test.beforeEach(() => {
        pickedFrom.length = 0;
      });

      async function putOffLinking(page: Page): Promise<Locator> {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        await expect(
          page.getByRole("button", { name: "Link Comics" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Not now" }).tap();
        await page.goto("/settings/library");
        const waiting = page.getByRole("list", { name: "From your backup" });
        await expect(waiting.getByRole("listitem")).toHaveCount(2);
        return waiting;
      }

      test("wait above Add a folder in Settings, Library, and drop off as each is linked", async ({
        page,
      }) => {
        const waiting = await putOffLinking(page);
        await expect(waiting).toContainText("was Internal storage › Comics");
        await expect(waiting).toContainText("was SD card › Manga");
        const last = await waiting.boundingBox();
        const add = await page
          .getByRole("button", { name: "Add a folder" })
          .boundingBox();
        expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(
          add?.y ?? 0,
        );
        const [linked, unlinked] = await Promise.all(
          ["Remove Sample Comics", "Remove Comics"].map((name) =>
            page.getByRole("button", { name, exact: true }).boundingBox(),
          ),
        );
        expect(unlinked?.x).toBe(linked?.x);

        await waiting.getByRole("button", { name: "Link Comics" }).tap();
        await expect(waiting.getByRole("listitem")).toHaveText([/^\s*Manga/u]);
        await waiting.getByRole("button", { name: "Link Manga" }).tap();

        await expect(waiting).toHaveCount(0);
      });

      test("open the picker where each was, from Backups and from Settings, Library, and a plain Add a folder nowhere", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        const manga = page.getByRole("button", { name: "Link Manga" });
        await manga.tap();
        await expect(manga).toHaveCount(0);
        await page.getByRole("button", { name: "Not now" }).tap();
        await page.goto("/settings/library");
        const comics = page.getByRole("button", { name: "Link Comics" });
        await comics.tap();
        await expect(comics).toHaveCount(0);
        await page.getByRole("button", { name: "Add a folder" }).tap();

        await expect
          .poll(() => pickedFrom)
          .toEqual([
            { name: "Manga", place: "SD card" },
            { name: "Comics", place: "Internal storage" },
            null,
          ]);
      });

      test("are removed there for good unless Undo brings them back", async ({
        page,
      }) => {
        const waiting = await putOffLinking(page);
        const comics = waiting.getByRole("button", { name: "Link Comics" });

        await waiting.getByRole("button", { name: "Remove Comics" }).tap();
        await expect(comics).toHaveCount(0);
        await notice(page, "Comics removed")
          .getByRole("button", { name: "Undo" })
          .tap();
        await expect(comics).toBeVisible();
        await waiting.getByRole("button", { name: "Remove Comics" }).tap();
        await waiting.getByRole("button", { name: "Remove Manga" }).tap();
        await expect(waiting).toHaveCount(0);
        await notice(page, "Manga removed")
          .getByRole("button", { name: "Dismiss" })
          .tap();
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);

        await page.reload();
        await expect(
          page.getByRole("button", { name: "Add a folder" }),
        ).toBeVisible();
        await expect(waiting).toHaveCount(0);
      });
    });

    test.describe("two folders with the same backup hint", () => {
      sampleWith({}, (backend) => ({
        ...backend,
        addLibraryFolder: (kept) => backend.addLibraryFolder(kept, null),
        foldersToLink: async () => {
          const result = await backend.foldersToLink();
          return {
            ...result,
            folders: result.folders.map(() => ({
              name: "Comics",
              place: "Internal storage",
            })),
          };
        },
        restoreBackup: async (handle) => {
          const result = await backend.restoreBackup(handle);
          return result.kind === "restored"
            ? {
                ...result,
                foldersToLink: result.foldersToLink.map(() => ({
                  name: "Comics",
                  place: "Internal storage",
                })),
              }
            : result;
        },
      }));

      test("renders both folders and removes only one per link", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();

        const links = page.getByRole("button", { name: "Link Comics" });
        await expect(links).toHaveCount(2);
        await links.first().tap();
        await expect(links).toHaveCount(1);
        await links.first().tap();
        await expect(links).toHaveCount(0);
      });
    });

    test.describe("a legacy backup with a whitespace password", () => {
      sampleWith({ restore: "password" }, (backend) => ({
        ...backend,
        openSealedBackup: (handle, typed) =>
          backend.openSealedBackup(
            handle,
            typed === "   " ? "sample password" : typed,
          ),
      }));

      test("submits the original password from the Open dialog", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        const asked = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(asked);

        await asked.getByLabel("Password").fill("   ");
        await asked.getByRole("button", { name: "Open" }).tap();

        await expect(
          page.getByRole("alertdialog", { name: "Restore this backup?" }),
        ).toBeVisible();
      });
    });

    test.describe("linking a restored folder", () => {
      let attempted = false;
      sampleWith({}, (backend) => ({
        ...backend,
        addLibraryFolder: () => {
          if (!attempted) {
            attempted = true;
            return null;
          }
          throw new CommandFailure({
            code: "folderUnreadable",
            message: "test folder refusal",
          });
        },
      }));
      test.beforeEach(() => {
        attempted = false;
      });

      test("keeps a cancelled picker silent and reports a typed link failure", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        const restored = notice(page, "Library restored");
        await restored.getByRole("button", { name: "Dismiss" }).tap();
        const link = page.getByRole("button", { name: "Link Comics" });
        const failure = page.getByText("Couldn’t read that folder");

        await link.tap();
        await expect(link).toBeEnabled();
        await expect(failure).toHaveCount(0);
        await link.tap();

        await expect(failure).toBeVisible();
        await expect(link).toBeVisible();
      });
    });

    test.describe("leaving during a relink refresh", () => {
      let added = false;
      let refresh = Promise.withResolvers<undefined>();
      let refreshing = Promise.withResolvers<undefined>();
      const scans = new FakeFolderScans(() => Promise.resolve());
      sampleWith({}, (backend) => ({
        ...backend,
        addLibraryFolder: (kept) => {
          added = true;
          return scans.add(kept, () => Promise.resolve("folderUnreadable"));
        },
        foldersToLink: async () => {
          if (added) {
            refreshing.resolve(undefined);
            await refresh.promise;
          }
          return backend.foldersToLink();
        },
      }));
      test.beforeEach(() => {
        added = false;
        refresh = Promise.withResolvers<undefined>();
        refreshing = Promise.withResolvers<undefined>();
      });
      test.afterEach(() => {
        refresh.resolve(undefined);
      });

      test("never offers the failed picker retry on the next page", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        await notice(page, "Library restored")
          .getByRole("button", { name: "Dismiss" })
          .tap();
        await page.getByRole("button", { name: "Link Comics" }).tap();
        await refreshing.promise;

        await page.getByRole("link", { name: "Back to Settings" }).tap();
        await expect(page).toHaveURL(/\/settings$/u);
        refresh.resolve(undefined);

        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await expect(page.getByText("Couldn’t read that folder")).toHaveCount(
          0,
        );
      });
    });

    test.describe("a blocked Recent listing", () => {
      sampleWith({}, (backend) => ({
        ...backend,
        recentBackups: () => new Promise(() => undefined),
      }));

      test("can choose a restore file before Recent responds", async ({
        page,
      }) => {
        await backups(page);

        await page.getByRole("button", { name: "Restore…" }).tap();

        await expect(
          page.getByRole("alertdialog", { name: "Restore this backup?" }),
        ).toBeVisible();
      });
    });

    test.describe("after leaving Backups with a retry offered", () => {
      sampleWith({ copy: "fails" });

      test("withdraws the retry when the viewport leaves phone width", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        await settle(page.getByRole("dialog", { name: "Save a copy" }));
        await page.getByRole("button", { name: "Save…" }).tap();
        const retry = page.getByRole("button", { name: "Try again" });
        await expect(retry).toBeVisible();

        await page.setViewportSize({ width: 820, height: 1180 });

        await expect(page).toHaveURL(/\/settings$/u);
        await expect(retry).toHaveCount(0);
      });
    });

    test.describe("Screenshot mode changed while Backups is open", () => {
      const device = "Private donor device";
      sampleWith({ backups: "trimmed" }, (backend) => ({
        ...backend,
        recentBackups: async () =>
          (await backend.recentBackups()).map((backup) => ({
            ...backup,
            device,
          })),
        chooseBackup: async () => {
          const answer = await backend.chooseBackup();
          return answer.kind === "preview"
            ? { ...answer, preview: { ...answer.preview, device } }
            : answer;
        },
      }));

      test("removes device names and counts from the mounted page and preview", async ({
        page,
      }) => {
        await backups(page);
        await expect(
          page.getByText(device, { exact: true }).first(),
        ).toBeVisible();
        await expect(
          page.getByText(
            /The last backup left out .+ reading sessions from before/u,
          ),
        ).toBeVisible();
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog");
        await expect(preview).toContainText(device);
        await expect(preview).toContainText(/Progress for 1,204 books/u);

        await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

        await expect(page.getByText(device, { exact: true })).toHaveCount(0);
        await expect(
          page.getByText(/The last backup left out reading from before/u),
        ).toHaveCount(1);
        await expect(preview).not.toContainText(device);
        await expect(preview).not.toContainText("1,204");
      });
    });

    test.describe("slow answers", () => {
      sampleWith({
        backups: "recent",
        copy: "slow",
        restore: "slow",
      });

      test("show Saving… while a copy is written, with Cancel held", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);

        await sheet.getByRole("button", { name: "Save…" }).tap();

        await expect(
          sheet.getByRole("button", { name: "Saving…" }),
        ).toBeVisible();
        await expect(
          sheet.getByRole("button", { name: "Cancel" }),
        ).toHaveAttribute("aria-disabled", "true");
        await expect(notice(page, "Saved to Drive › Backups")).toBeVisible();
        await expect(sheet).toBeHidden();
      });

      test("keep the dialog through Back and a tap outside while restoring, then one Back leaves", async ({
        page,
      }) => {
        await page.goto("/settings");
        await page.getByRole("link", { name: /^Backups/ }).tap();
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog");
        await preview.getByRole("button", { name: "Restore" }).tap();
        await expect(
          preview.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();

        await page.goBack();
        await page.goBack();
        await page.touchscreen.tap(8, 8);

        await expect(preview).toBeVisible();
        await expect(page).toHaveURL(/\/settings\/backups$/u);
        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(preview).toBeHidden();
        await page.goBack();
        await expect(
          page.getByRole("heading", { level: 1, name: "Settings" }),
        ).toBeVisible();
      });

      test("keep the app open for every Back pressed at once while restoring, with nothing beneath the page", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog");
        await preview.getByRole("button", { name: "Restore" }).tap();
        await expect(
          preview.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();

        const stayed = await page.evaluate(() =>
          Array.from({ length: 3 }, () => window.__omnileafStepBack?.()),
        );

        expect(stayed).toEqual([true, true, true]);
        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(preview).toBeHidden();
        await expect(page).toHaveURL(/\/settings\/backups$/u);
        expect(await page.evaluate(() => window.__omnileafStepBack?.())).toBe(
          false,
        );
      });

      test("keep the app and the sheet open for every Back pressed at once while a copy is saved, with nothing beneath the page", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        const sheet = page.getByRole("dialog", { name: "Save a copy" });
        await settle(sheet);
        await sheet.getByRole("button", { name: "Save…" }).tap();
        await expect(
          sheet.getByRole("button", { name: "Saving…" }),
        ).toBeVisible();

        const stayed = await pressBack(page, 3);

        expect(stayed).toEqual([true, true, true]);
        await expect(sheet).toBeVisible();
        await expect(notice(page, "Saved to Drive › Backups")).toBeVisible();
        await expect(sheet).toBeHidden();
        await expect(page).toHaveURL(/\/settings\/backups$/u);
      });

      for (const presses of [2, 3]) {
        test(`keep the dialog and its page through ${String(presses)} Backs pressed before the page handles the first, then one Back leaves`, async ({
          page,
        }) => {
          await page.goto("/settings");
          await page.getByRole("link", { name: /^Backups/ }).tap();
          await page.getByRole("button", { name: "Restore…" }).tap();
          const preview = page.getByRole("alertdialog");
          await preview.getByRole("button", { name: "Restore" }).tap();
          await expect(
            preview.getByRole("button", { name: "Restoring…" }),
          ).toBeVisible();

          await page.evaluate((times) => {
            for (let press = 0; press < times; press += 1) {
              history.back();
            }
          }, presses);

          await expect(notice(page, "Library restored")).toBeVisible();
          await expect(preview).toBeHidden();
          await expect(page).toHaveURL(/\/settings\/backups$/u);
          await page.goBack();
          await expect(
            page.getByRole("heading", { level: 1, name: "Settings" }),
          ).toBeVisible();
        });
      }
    });

    test.describe("left mid-way", () => {
      const waiting: (() => void)[] = [];
      const shown: { page?: Page } = {};
      let work = new FakeBackupWork();
      let isCovered = false;
      let fails = false;
      let isOvertaken = false;
      const held =
        <Args extends unknown[], Answer>(answer: (...asked: Args) => Answer) =>
        async (...asked: Args): Promise<Awaited<Answer>> => {
          await new Promise<void>((finish) => {
            waiting.push(finish);
          });
          return await answer(...asked);
        };
      const finish = async (): Promise<void> => {
        await expect.poll(() => waiting.length).toBe(1);
        waiting.shift()?.();
      };

      sampleWith({ backups: "recent" }, (backend) => {
        const tracked = () =>
          work.tracking({
            backUpNow: held(() => {
              if (isOvertaken) {
                return { kind: "stopped" as const };
              }
              return fails
                ? { kind: "failed" as const, failure: "crashed" as const }
                : backend.backUpNow();
            }),
            saveBackupCopy: held(backend.saveBackupCopy),
            chooseBackup: backend.chooseBackup,
            chooseRecentBackup: backend.chooseRecentBackup,
            chooseHomeBackup: backend.chooseHomeBackup,
            openSealedBackup: backend.openSealedBackup,
            restoreBackup: (handle) => {
              isOvertaken = true;
              return held(backend.restoreBackup)(handle);
            },
            undoRestore: backend.undoRestore,
            chooseBackupsFolder: backend.chooseBackupsFolder,
          });
        return {
          ...backend,
          backUpNow: () => tracked().backUpNow(),
          saveBackupCopy: (password) => tracked().saveBackupCopy(password),
          chooseBackup: () => tracked().chooseBackup(),
          restoreBackup: (handle) => tracked().restoreBackup(handle),
          undoRestore: (copy) => tracked().undoRestore(copy),
          backupWork: () => work.commands.backupWork(),
          takeBackupResult: (id) => work.commands.takeBackupResult(id),
          appLockCovering: () => isCovered,
        };
      });

      test.beforeEach(({ page }) => {
        waiting.length = 0;
        isCovered = false;
        fails = false;
        isOvertaken = false;
        shown.page = page;
        work = new FakeBackupWork(async (list) => {
          if (shown.page !== undefined) {
            await emitFakeEvent(shown.page, "backup-work-changed", list).catch(
              () => undefined,
            );
          }
        });
      });

      test.afterEach(() => {
        delete shown.page;
        for (const release of waiting.splice(0)) {
          release();
        }
      });

      async function leaveForTheLibrary(page: Page): Promise<void> {
        await page.goBack();
        await page.goBack();
        await expect(
          page.getByRole("heading", { level: 1, name: "Library" }),
        ).toBeVisible();
      }

      async function backupsFromTheLibrary(page: Page): Promise<void> {
        await page.goto("/");
        await page.goto("/settings");
        await page.getByRole("link", { name: /^Backups/ }).tap();
        await expect(
          page.getByRole("heading", { level: 1, name: "Backups" }),
        ).toBeVisible();
      }

      test("Automatic, How often and Keep change while a backup runs", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        const busy = page.getByRole("button", { name: "Backing up…" });
        await expect(busy).toBeVisible();
        await expect(busy.locator("[role=status], svg").first()).toBeVisible();
        const automatic = page.getByRole("switch", {
          name: "Automatic backups",
        });
        const often = page.getByRole("button", { name: /^How often/ });
        const keep = page.getByRole("button", { name: /^Keep/ });

        await automatic.tap();
        await expect(automatic).not.toBeChecked();
        await expect(often).toBeDisabled();
        await automatic.tap();
        await expect(automatic).toBeChecked();
        await often.tap();
        await page.getByRole("radio", { name: "Every week" }).tap();
        await expect(often).toContainText("Every week");
        await keep.tap();
        await page.getByRole("radio", { name: "Last 3", exact: true }).tap();
        await expect(keep).toContainText("Last 3");
        await expect(busy).toBeVisible();

        await finish();
        await expect(notice(page, "Backed up")).toBeVisible();
        await expect(page.locator("[data-backup-status]")).toContainText(
          "Today, 16:02",
        );
        await expect(often).toContainText("Every week");
        await expect(keep).toContainText("Last 3");
      });

      test("Restore… and Save a copy… open while a backup runs", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        const busy = page.getByRole("button", { name: "Backing up…" });
        await expect(busy).toBeVisible();

        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog", {
          name: "Restore this backup?",
        });
        await preview.getByRole("button", { name: "Cancel" }).tap();
        await expect(preview).toBeHidden();
        await page.getByRole("button", { name: "Save a copy…" }).tap();
        await expect(
          page.getByRole("dialog", { name: "Save a copy" }),
        ).toBeVisible();

        await finish();
        await expect(notice(page, "Backed up")).toBeVisible();
      });

      test("a restore confirmed while a backup runs says the backup stopped, then that the library is restored", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog");
        await preview.getByRole("button", { name: "Restore" }).tap();
        await expect(
          preview.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();
        await expect.poll(() => waiting.length).toBe(2);

        waiting.shift()?.();
        await expect(notice(page, "Backup stopped")).toBeVisible();
        await finish();
        await page.clock.fastForward(NOTICE_WINDOW_MS);

        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(preview).toBeHidden();
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();
      });

      test("a backup shows as running to someone who comes back, and says how it ended", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();

        await page.goto("/settings");
        await page.getByRole("link", { name: /^Backups/ }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();

        await finish();
        await expect(notice(page, "Backed up")).toHaveCount(1);
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();
        expect(work.commands.backupWork()).toMatchObject({ works: [] });
      });

      test("a backup that ends while its page is closed says so where the reader is, once", async ({
        page,
      }) => {
        await backupsFromTheLibrary(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();
        await leaveForTheLibrary(page);

        await finish();

        await expect(notice(page, "Backed up")).toBeVisible();
        await page.reload();
        await expect(
          page.getByRole("heading", { level: 1, name: "Library" }),
        ).toBeVisible();
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await expect(notice(page, "Backed up")).toHaveCount(0);
      });

      test("a restore shows its dialog to someone who comes back, then its Undo", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog", {
          name: "Restore this backup?",
        });
        await preview.getByRole("button", { name: "Restore" }).tap();
        await expect(
          preview.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();

        await page.reload();
        await expect(
          preview.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();
        await expect(preview).toContainText("Progress for 1,204 books");

        await finish();
        await expect(preview).toBeHidden();
        const restored = notice(page, "Library restored");
        await expect(restored).toHaveCount(1);
        await restored.getByRole("button", { name: "Undo" }).tap();
        await expect(notice(page, "Restore undone")).toBeVisible();
      });

      test("an Undo begun from the app's notice is seen on the open page once it ends", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        await expect(
          page.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();
        await page.goto("/settings");
        await finish();
        const restored = notice(page, "Library restored");
        await expect(restored).toBeVisible();
        await page.getByRole("link", { name: /^Backups/ }).tap();
        const card = page.getByRole("button", { name: "Not now" });
        await expect(card).toBeVisible();

        await restored.getByRole("button", { name: "Undo" }).tap();

        await expect(notice(page, "Restore undone")).toBeVisible();
        await expect(card).toHaveCount(0);
      });

      /** Waits until the work has ended and the page has nothing left to ask about it. */
      async function expectEndedUntold(page: Page): Promise<void> {
        await expect
          .poll(() =>
            work.commands
              .backupWork()
              .works.map(({ outcome }) => outcome?.kind),
          )
          .toHaveLength(1);
        await expect
          .poll(() => work.commands.backupWork().works[0]?.outcome)
          .not.toBeNull();
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      }

      test("a restore that ends under the lock screen says so, with its Undo, once the screen lifts", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        const restoring = page.getByRole("button", { name: "Restoring…" });
        await expect(restoring).toBeVisible();
        isCovered = true;
        await page.reload();
        await expect(restoring).toBeVisible();

        await finish();
        await expectEndedUntold(page);
        await page.evaluate(() => {
          window.dispatchEvent(new Event("omnileaf-lock-cover-lifted"));
        });

        const restored = notice(page, "Library restored");
        await expect(restored).toHaveCount(1);
        await restored.getByRole("button", { name: "Undo" }).tap();
        await expect(notice(page, "Restore undone")).toBeVisible();
      });

      test("a backup that ends while a book is open says so once the book is closed", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();
        await page.goto(`/read/${sampleBookId(4, 3)}`);
        const close = page.getByRole("link", { name: /^Back to / });
        await expect(close).toBeVisible();

        await finish();
        await expectEndedUntold(page);
        await pressControl(close, "tap");

        await expect(page).not.toHaveURL(/\/read\//);
        await expect(notice(page, "Backed up")).toBeVisible();
      });

      test("a backup tried again from the app's notice is busy on the open page", async ({
        page,
      }) => {
        await backups(page);
        fails = true;
        await page.getByRole("button", { name: "Back up now" }).tap();
        await page.goto("/settings");
        await finish();
        const failed = notice(page, "Couldn’t back up. Nothing was saved.");
        await expect(failed).toBeVisible();
        fails = false;
        await page.getByRole("link", { name: /^Backups/ }).tap();
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();

        await failed.getByRole("button", { name: "Try again" }).tap();

        await expect(failed).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();
        await finish();
        await expect(notice(page, "Backed up")).toHaveCount(1);
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();
      });

      test("a restore that ends elsewhere in the app says so there, with its Undo", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        await expect(
          page.getByRole("button", { name: "Restoring…" }),
        ).toBeVisible();
        await page.goto("/");
        await expect(
          page.getByRole("heading", { level: 1, name: "Library" }),
        ).toBeVisible();

        await finish();

        const restored = notice(page, "Library restored");
        await expect(restored).toBeVisible();
        await restored.getByRole("button", { name: "Undo" }).tap();
        await expect(notice(page, "Restore undone")).toBeVisible();
      });
    });

    test.describe("a backup with a password", () => {
      sampleWith({ backups: "recent", restore: "password" });

      test("keeps a wrong password, selected, then opens with the right one", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        const asked = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(asked);

        await asked.getByLabel("Password").fill("harbour-gate");
        await asked.getByRole("button", { name: "Open" }).tap();
        await expect(
          asked.getByText("That password doesn’t open this backup."),
        ).toBeVisible();
        await expect(asked.getByLabel("Password")).toHaveValue("harbour-gate");
        await expect(asked.getByLabel("Password")).toBeFocused();
        await expect
          .poll(() => selectedTextOf(asked.getByLabel("Password")))
          .toBe("harbour-gate");

        await page.goBack();
        await expect(asked).toBeHidden();
        await page.getByRole("button", { name: "Restore…" }).tap();
        await asked.getByLabel("Password").fill("sample password");
        await asked.getByRole("button", { name: "Open" }).tap();
        await expect(
          page.getByRole("alertdialog", { name: "Restore this backup?" }),
        ).toBeVisible();
      });
    });

    test.describe("a password still being tried", () => {
      let tried = Promise.withResolvers<undefined>();
      sampleWith({ backups: "recent", restore: "password" }, (backend) => ({
        ...backend,
        openSealedBackup: async (...asked) => {
          await tried.promise;
          return backend.openSealedBackup(...asked);
        },
      }));
      test.beforeEach(() => {
        tried = Promise.withResolvers<undefined>();
      });

      test("keeps the app and the dialog open for every Back pressed at once and a tap outside, with nothing beneath the page", async ({
        page,
      }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        const asked = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(asked);
        await asked.getByLabel("Password").fill("sample password");
        await asked.getByRole("button", { name: "Open" }).tap();

        const stayed = await pressBack(page, 3);
        await page.touchscreen.tap(8, 8);

        expect(stayed).toEqual([true, true, true]);
        await expect(asked).toBeVisible();
        tried.resolve(undefined);
        await expect(
          page.getByRole("alertdialog", { name: "Restore this backup?" }),
        ).toBeVisible();
      });

      test("Cancel gives the backup up while its password is tried, and a late answer opens nothing", async ({
        page,
      }) => {
        await backups(page);
        const restore = page.getByRole("button", { name: "Restore…" });
        await restore.tap();
        const asked = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(asked);
        await asked.getByLabel("Password").fill("sample password");
        await asked.getByRole("button", { name: "Open" }).tap();

        await asked.getByRole("button", { name: "Cancel" }).tap();

        await expect(asked).toHaveCount(0);
        tried.resolve(undefined);
        await restore.tap();
        await expect(asked).toBeVisible();
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      });
    });

    for (const [restore, said] of [
      ["notbackup", "That file isn’t an Omnileaf backup."],
      ["damaged", "This backup is damaged and can’t be read."],
      [
        "newer",
        "This backup is from a newer Omnileaf. Update the app, then try again.",
      ],
    ] as const) {
      test.describe(`a chosen file that is ${restore}`, () => {
        sampleWith({ backups: "recent", restore });

        test(`refuses it with "${said}"`, async ({ page }) => {
          await backups(page);

          await page.getByRole("button", { name: "Restore…" }).tap();

          await expect(notice(page, said)).toBeVisible();
          await expect(page.getByRole("alertdialog")).toBeHidden();
        });
      });
    }

    test.describe("a restore that fails", () => {
      sampleWith({ backups: "recent", restore: "fails" });

      test("says nothing changed and offers to try again", async ({ page }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();

        await expect(
          notice(page, "Couldn’t restore. Nothing changed.").getByRole(
            "button",
            {
              name: "Try again",
            },
          ),
        ).toBeVisible();
      });
    });

    test.describe("an Undo that fails", () => {
      sampleWith({ backups: "recent", undo: "fails" });

      test("keeps saying where the earlier library is", async ({ page }) => {
        await backups(page);
        await page.getByRole("button", { name: "Restore…" }).tap();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: "Restore" })
          .tap();
        await notice(page, "Library restored")
          .getByRole("button", { name: "Undo" })
          .tap();

        const kept = notice(
          page,
          "Couldn’t undo. Your earlier library is in Recent as Before restoring.",
        );
        await expect(kept).toBeVisible();
        await page.clock.runFor(30_000);
        await expect(kept).toBeVisible();
      });
    });

    test.describe("Back up now on a full phone", () => {
      sampleWith({ backups: "recent", backupnow: "full" });

      test("says the phone is out of space", async ({ page }) => {
        await backups(page);

        await page.getByRole("button", { name: "Back up now" }).tap();

        await expect(
          notice(page, "Couldn’t back up. This phone is out of space."),
        ).toBeVisible();
      });
    });

    test.describe("late backups", () => {
      sampleWith({ backups: "late" });

      test("say Android didn't run them and offer the battery settings", async ({
        page,
      }) => {
        await backups(page);

        await expect(page.getByText("4 days ago")).toBeVisible();
        await expect(
          page.getByText("Android didn’t run the last backups."),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Battery settings" }),
        ).toBeVisible();
      });
    });

    test.describe("backups failing for four days", () => {
      sampleWith({ backups: "failing" });

      test("show only the failure line, and Backups stopped on the Settings row", async ({
        page,
      }) => {
        await backups(page);

        await expect(
          page.getByText("Couldn’t back up on Today, 13:02"),
        ).toBeVisible();
        await expect(
          page.getByText("Android didn’t run the last backups."),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Battery settings" }),
        ).toHaveCount(0);
        await page.goto("/settings");
        await expect(
          page.getByRole("link", { name: "Backups Backups stopped" }),
        ).toBeVisible();
      });
    });

    test.describe("backups only inside the app", () => {
      const { finishBackup } = sampleHoldingBackups("inside");

      test("warn they are erased with the app until one has reached the folder chosen", async ({
        page,
      }) => {
        await backups(page);

        await expect(
          page.getByRole("button", { name: "Folder Inside the app" }),
        ).toBeVisible();
        const warning = page.getByText("Erased with the app.");
        await expect(warning).toBeVisible();
        const mark = await boxOf(warning.locator("[data-icon]"));
        expect([mark.width, mark.height]).toEqual([18, 18]);

        const choose = page.getByRole("button", { name: "Choose a folder" });
        await expect(choose).toHaveCSS("padding-inline", "16px");
        await choose.tap();

        await expect(folderRow(page, CHOSEN_FOLDER)).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();
        await expect(statusBlock(page)).toContainText("Inside the app");
        await expect(
          page.getByText("The last backup is erased with the app."),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Choose a folder" }),
        ).toHaveCount(0);

        await finishBackup();

        await expect(notice(page, "Backed up")).toBeVisible();
        await expect(statusBlock(page)).toContainText(CHOSEN_FOLDER);
        await expect(page.getByText(/erased with the app/iu)).toHaveCount(0);
      });
    });

    test.describe("a Backups folder that can't be reached", () => {
      sampleWith({ backups: "unreachable" });

      test("says so on the page, the Settings row and, after three days, Needs attention", async ({
        page,
      }) => {
        await backups(page);
        await expect(
          page.getByText("Couldn’t save to Omnileaf › Backups"),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Choose the folder again" }),
        ).toBeVisible();

        await page.clock.setFixedTime(THREE_DAYS_LATER);
        await page.goto("/settings");
        await expect(
          page.getByRole("link", { name: "Backups Backups stopped" }),
        ).toBeVisible();
        await page.getByRole("button", { name: /^Needs attention/ }).tap();
        const sheet = page.getByRole("dialog", { name: "Needs attention" });
        await expect(sheet).toContainText("Backups stopped");
        await expect(sheet).toContainText(
          "Omnileaf can’t save to Omnileaf › Backups.",
        );
        await expect(
          sheet.getByRole("button", { name: "Choose the folder again" }),
        ).toBeVisible();
      });

      test("leaves 12px above and below Needs attention's words and the button under them", async ({
        page,
      }) => {
        await page.clock.setFixedTime(THREE_DAYS_LATER);
        await page.goto("/settings");
        await page.getByRole("button", { name: /^Needs attention/ }).tap();
        const sheet = page.getByRole("dialog", { name: "Needs attention" });
        await settle(sheet);

        const row = await boxOf(sheet.getByRole("listitem"));
        const title = await boxOf(
          sheet.getByText("Backups stopped", { exact: true }),
        );
        const fix = await boxOf(
          sheet.getByRole("button", { name: "Choose the folder again" }),
        );

        expect(title.y - row.y).toBeCloseTo(12, 0);
        expect(row.y + row.height - (fix.y + fix.height)).toBeCloseTo(12, 0);
      });
    });

    test.describe("a folder chosen for backups alone", () => {
      sampleWith({ backups: "chosen" });

      test("is named by the status and the Folder row, and a backup goes there", async ({
        page,
      }) => {
        await backups(page);

        await expect(statusBlock(page)).toContainText(CHOSEN_FOLDER);
        await expect(folderRow(page, CHOSEN_FOLDER)).toBeVisible();
        await expect(page.getByText("Erased with the app.")).toHaveCount(0);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(notice(page, "Backed up")).toBeVisible();
        await expect(statusBlock(page)).toContainText("Today, 16:02");
        await expect(statusBlock(page)).toContainText(CHOSEN_FOLDER);
      });

      test("goes by a stand-in under Screenshot mode", async ({ page }) => {
        await turnOnScreenshotMode(page);
        await backups(page);

        await expect(statusBlock(page)).toContainText("›");
        await expect(page.getByRole("main")).not.toContainText("Documents");
        await expect(page.getByRole("main")).not.toContainText(
          "Internal storage",
        );
      });
    });

    test.describe("choosing a folder for backups", () => {
      const { finishBackup } = sampleHoldingBackups("recent");

      test("during a backup waits for it, and says so", async ({ page }) => {
        await backups(page);
        await page.getByRole("button", { name: "Back up now" }).tap();
        await expect(
          page.getByRole("button", { name: "Backing up…" }),
        ).toBeVisible();

        await folderRow(page, "Omnileaf › Backups").tap();
        await expect(
          folderRow(page, "Waiting for the backup to finish"),
        ).toBeVisible();
        await finishBackup();

        await expect(folderRow(page, CHOSEN_FOLDER)).toBeVisible();
        await finishBackup();
        await expect(notice(page, "Backed up")).toHaveCount(1);
        await expect(statusBlock(page)).toContainText(CHOSEN_FOLDER);
        await expect(
          page.getByRole("button", { name: "Back up now" }),
        ).toBeEnabled();
      });

      test("from the Folder row sends them there and leaves the older ones out of Recent", async ({
        page,
      }) => {
        await backups(page);
        await expect(
          page.getByRole("heading", { level: 2, name: "Recent" }),
        ).toBeVisible();

        await folderRow(page, "Omnileaf › Backups").tap();

        await expect(folderRow(page, CHOSEN_FOLDER)).toBeVisible();
        await expect(statusBlock(page)).toContainText("Omnileaf › Backups");
        await expect(
          page.getByRole("heading", { level: 2, name: "Recent" }),
        ).toHaveCount(0);
        await expect(page).toHaveURL(/\/settings\/backups$/u);

        await finishBackup();

        await expect(statusBlock(page)).toContainText(CHOSEN_FOLDER);
        await expect(
          page.getByRole("region", { name: "Recent" }).getByRole("button"),
        ).toHaveCount(1);
      });
    });

    test.describe("a picker for the Backups folder left with Back", () => {
      let asked = 0;
      sampleWith({ backups: "recent" }, (backend) => ({
        ...backend,
        chooseBackupsFolder: () => {
          asked += 1;
          return "cancelled" as const;
        },
      }));
      test.beforeEach(() => {
        asked = 0;
      });

      test("changes and says nothing", async ({ page }) => {
        await backups(page);

        await folderRow(page, "Omnileaf › Backups").tap();
        await expect.poll(() => asked).toBe(1);
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);

        await expect(folderRow(page, "Omnileaf › Backups")).toBeVisible();
        await expect(notice(page, "Couldn’t")).toHaveCount(0);
      });
    });

    test.describe("a folder the app can only read", () => {
      sampleWith({ backups: "recent", backupsfolder: "readonly" });

      test("is refused with the reason", async ({ page }) => {
        await backups(page);

        await folderRow(page, "Omnileaf › Backups").tap();

        await expect(
          notice(
            page,
            "Omnileaf can only read that folder. Choose another one.",
          ),
        ).toBeVisible();
        await expect(folderRow(page, "Omnileaf › Backups")).toBeVisible();
      });
    });

    test.describe("a choice of folder the app can no longer read", () => {
      sampleWith({ backups: "choicelost" });

      test("is told on the page and after three days in Needs attention, until a folder is chosen", async ({
        page,
      }) => {
        await backups(page);
        await expect(statusBlock(page)).toContainText(
          "Omnileaf lost track of the backups folder.",
        );
        await expect(folderRow(page, "Inside the app")).toBeVisible();

        await page.clock.setFixedTime(THREE_DAYS_LATER);
        await page.goto("/settings");
        await page.getByRole("button", { name: /^Needs attention/ }).tap();
        const sheet = page.getByRole("dialog", { name: "Needs attention" });
        await expect(sheet).toContainText(
          "Omnileaf lost track of the backups folder.",
        );
        await settle(sheet);
        await sheet
          .getByRole("button", { name: "Choose the folder again" })
          .tap();

        await expect(
          page.getByRole("button", { name: /^Needs attention/ }),
        ).toHaveCount(0);
      });
    });

    test.describe("a folder picked after the app stopped waiting", () => {
      sampleWith({ backups: "recent" });

      test("is said to have come too late, on whichever page is open", async ({
        page,
      }) => {
        await page.goto("/");
        await expect(
          page.getByRole("heading", { level: 1, name: "Library" }),
        ).toBeVisible();

        await emitFakeEvent(page, "folder-picked-too-late");

        await expect(
          notice(
            page,
            "The picker was open too long. Choose the folder again.",
          ),
        ).toBeVisible();
      });
    });

    test.describe("a folder that cannot take backups", () => {
      sampleWith({ backups: "recent" }, (backend) => ({
        ...backend,
        chooseBackupsFolder: () => {
          throw new CommandFailure({
            code: "internal",
            message: "test folder refusal",
          });
        },
      }));

      test("says so and keeps the folder there was", async ({ page }) => {
        await backups(page);

        await folderRow(page, "Omnileaf › Backups").tap();

        await expect(
          notice(page, "Couldn’t use that folder. Try again."),
        ).toBeVisible();
        await expect(folderRow(page, "Omnileaf › Backups")).toBeVisible();
      });
    });

    test.describe("a folder chosen for backups that went", () => {
      sampleWith({ backups: "chosenlost" });

      test("is named by the page, which takes another once it is chosen", async ({
        page,
      }) => {
        await backups(page);
        await expect(
          page.getByText(`Couldn’t save to ${CHOSEN_FOLDER}`),
        ).toBeVisible();
        await expect(folderRow(page, "Inside the app")).toBeVisible();
        await expect(page.getByText("Erased with the app.")).toBeVisible();

        await page
          .getByRole("button", { name: "Choose the folder again" })
          .tap();

        await expect(folderRow(page, CHOSEN_FOLDER)).toBeVisible();
        await expect(page.getByText(/^Couldn’t save to/u)).toHaveCount(0);
        await expect(page.getByText("Erased with the app.")).toHaveCount(0);
      });

      test("asks for attention after three days, until another is chosen from there", async ({
        page,
      }) => {
        await page.clock.setFixedTime(THREE_DAYS_LATER);
        await page.goto("/settings");
        await page.getByRole("button", { name: /^Needs attention/ }).tap();
        const sheet = page.getByRole("dialog", { name: "Needs attention" });
        await expect(sheet).toContainText(
          `Omnileaf can’t save to ${CHOSEN_FOLDER}.`,
        );
        await settle(sheet);

        await sheet
          .getByRole("button", { name: "Choose the folder again" })
          .tap();

        await expect(
          page.getByRole("button", { name: /^Needs attention/ }),
        ).toHaveCount(0);
        await expect(page).toHaveURL(/\/settings$/u);
      });
    });

    test.describe("while 18+ series are hidden", () => {
      const sample = sampleWith({ backups: "trimmed" });

      test("tells no count of what a backup holds or what it left out", async ({
        page,
      }) => {
        await sample.backend.setLibraryAdultContent({
          treatment: "hide",
          countsAgeRatings: true,
        });
        await backups(page);

        await expect(
          page.getByText(/^The last backup left out reading from before /u),
        ).toBeVisible();
        await page.getByRole("button", { name: "Restore…" }).tap();
        await expect(page.getByRole("alertdialog")).toContainText(
          "Progress, bookmarks, history, categories and tags",
        );
      });
    });

    test.describe("under Screenshot mode", () => {
      sampleWith({ backups: "recent" });

      test("tells no count and names folders with stand-ins", async ({
        page,
      }) => {
        await turnOnScreenshotMode(page);
        await backups(page);

        await expect(page.getByRole("main")).not.toContainText("Omnileaf ›");
        await page.getByRole("button", { name: "Restore…" }).tap();
        const preview = page.getByRole("alertdialog");
        await expect(preview).toContainText(
          "Progress, bookmarks, history, categories and tags",
        );
        await preview.getByRole("button", { name: "Restore" }).tap();
        const card = page.getByRole("region", {
          name: "Link your folders to bring the books back",
        });
        await expect(card).toBeVisible();
        await expect(card).not.toContainText("Comics");
        await expect(card).not.toContainText("Internal storage");
      });
    });
  },
);

test.describe("Backups away from an Android phone", { tag: "@native" }, () => {
  test("its address goes back to Settings", async ({ page, platform }) => {
    test.skip(platform === "android", "Android phones open Backups");

    await page.goto("/settings/backups");

    await expect(page).not.toHaveURL(/\/settings\/backups/u);
    await expect(
      page.getByRole("heading", { level: 1, name: "Backups" }),
    ).toHaveCount(0);
  });
});

test.describe("Settings on other phones", () => {
  test("lists no Backups row", async ({ page, platform }) => {
    test.skip(platform === "android", "Android phones list Backups");

    await page.goto("/settings");

    await expect(
      page.getByRole("link", { name: /Privacy and security/ }).first(),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^Backups/ })).toHaveCount(0);
  });
});
