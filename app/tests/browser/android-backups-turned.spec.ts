import type { Locator, Page } from "@playwright/test";

import {
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { HeldBackupWork } from "./held-backup-work.ts";
import { iconsOffTheirLine } from "./icon-lines.ts";
import {
  freshSampleLibraryOn,
  SCREENS,
  serveSampleArt,
  visit,
} from "./screens.ts";
import { pressBack } from "./shell-backs.ts";

const SAMPLE_NOW = new Date("2026-12-20T16:45:00Z");
const THREE_DAYS_LATER = new Date("2026-12-22T16:45:00Z");
const PASSWORD = "sample password";
/** Work that has run this long shows its bar. */
const LONG_MS = 2_000;

const PHONES = [
  {
    phone: "a phone",
    upright: { width: 390, height: 844 },
    sideways: { width: 844, height: 390 },
  },
  {
    phone: "a small phone",
    upright: { width: 320, height: 640 },
    sideways: { width: 640, height: 320 },
  },
] as const;
const [{ upright: UPRIGHT, sideways: SIDEWAYS }] = PHONES;
const TOO_LARGE = [
  { window: "an unfolded phone", size: { width: 700, height: 840 } },
  { window: "a tablet", size: { width: 1024, height: 768 } },
] as const;

/** What the keyboard leaves of a phone on its side. */
const OVER_KEYBOARD = 190;

const asked = { restores: 0, backups: 0, copies: 0 };

function counting(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    restoreBackup: (handle) => {
      asked.restores += 1;
      return backend.restoreBackup(handle);
    },
    backUpNow: () => {
      asked.backups += 1;
      return backend.backUpNow();
    },
    saveBackupCopy: (password) => {
      asked.copies += 1;
      return backend.saveBackupCopy(password);
    },
  };
}

function sampleAtWork(sampleAsked: Readonly<Record<string, string>>) {
  const held = new HeldBackupWork(SAMPLE_NOW.getTime());
  const sample = freshSampleLibraryOn("android", sampleAsked);
  test.use({
    backend: counting(held.holding(sample.backend)),
    timezoneId: "UTC",
    locale: "en-GB",
    colorScheme: "light",
    viewport: UPRIGHT,
  });
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Backups are on Android phones only");
    Object.assign(asked, { restores: 0, backups: 0, copies: 0 });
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

function button(within: Page | Locator, name: string | RegExp): Locator {
  return within.getByRole("button", { name, exact: true });
}

function backupsHeading(page: Page): Locator {
  return page.getByRole("heading", {
    level: 1,
    name: "Backups",
    includeHidden: true,
  });
}

async function openBackups(page: Page): Promise<void> {
  await page.goto("/settings");
  await page.getByRole("link", { name: /^Backups/u }).tap();
  await expect(backupsHeading(page)).toBeVisible();
  await expect(button(page, "Back up now")).toBeEnabled();
}

function backupsRow(page: Page): Locator {
  return page
    .getByRole("link", { name: /^Backups/u })
    .filter({ visible: true });
}

/** Notes every frame in which the page has no title, answering how to read them. */
async function watchForAnEmptyPage(
  page: Page,
): Promise<() => Promise<readonly string[]>> {
  const empty = await page.evaluateHandle(() => {
    const seen: string[] = [];
    const look = (): void => {
      if (document.querySelector("main h1") === null) {
        seen.push(`${location.pathname} at ${String(innerWidth)}`);
      }
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  return () => empty.evaluate((seen) => seen);
}

async function expectNothingOverflows(page: Page): Promise<void> {
  expect(await sidewaysOverflow(page, "body")).toEqual([]);
  for (const over of await page
    .locator("[role=dialog], [role=alertdialog]")
    .all()) {
    await settle(over);
    const { inside, across, cutOff } = await over.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return {
        inside:
          left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight,
        across: element.scrollWidth - element.clientWidth,
        cutOff:
          getComputedStyle(element).overflowY === "auto"
            ? 0
            : element.scrollHeight - element.clientHeight,
      };
    });
    expect({ inside, across, cutOff }).toEqual({
      inside: true,
      across: 0,
      cutOff: 0,
    });
  }
}

interface Opened {
  readonly name: string;
  readonly open: (page: Page, held: HeldBackupWork) => Promise<void>;
  readonly isStillOpen: (page: Page) => Promise<void>;
  /** Ends what is open, which shows that it was carried on with once and not begun again. */
  readonly end: (page: Page, held: HeldBackupWork) => Promise<void>;
}

const passwordDialog = (page: Page): Locator =>
  page.getByRole("dialog", { name: "This backup has a password" });
const previewDialog = (page: Page): Locator =>
  page.getByRole("alertdialog", { name: "Restore this backup?" });
const copySheet = (page: Page): Locator =>
  page.getByRole("dialog", { name: "Save a copy" });

async function askForThePassword(
  page: Page,
  held: HeldBackupWork,
): Promise<void> {
  await button(page, "Restore…").tap();
  await held.finish("chooseBackup");
  await settle(passwordDialog(page));
  await passwordDialog(page).getByLabel("Password").fill(PASSWORD);
}

async function preview(page: Page, held: HeldBackupWork): Promise<void> {
  await askForThePassword(page, held);
  await button(passwordDialog(page), "Open").tap();
  await settle(previewDialog(page));
}

async function expectRestoredOnce(page: Page): Promise<void> {
  await expect(page.getByText("Library restored")).toBeVisible();
  await expect(previewDialog(page)).toHaveCount(0);
  expect(asked.restores).toBe(1);
}

const OPENED: readonly Opened[] = [
  {
    name: "a password half typed",
    open: askForThePassword,
    isStillOpen: async (page) => {
      const field = passwordDialog(page).getByLabel("Password");
      await expect(field).toHaveValue(PASSWORD);
      await expect(field).toBeFocused();
    },
    end: async (page) => {
      await button(passwordDialog(page), "Open").tap();
      await expect(previewDialog(page)).toBeVisible();
    },
  },
  {
    name: "a restore to confirm",
    open: preview,
    isStillOpen: async (page) => {
      await expect(button(previewDialog(page), "Restore")).toBeEnabled();
    },
    end: async (page, held) => {
      await button(previewDialog(page), "Restore").tap();
      await held.finish("restoreBackup");
      await expectRestoredOnce(page);
    },
  },
  {
    name: "a restore under way",
    open: async (page, held) => {
      await preview(page, held);
      await button(previewDialog(page), "Restore").tap();
      await held.asked("restoreBackup");
      await page.clock.fastForward(LONG_MS);
    },
    isStillOpen: async (page) => {
      await expect(previewDialog(page).getByRole("progressbar")).toBeVisible();
      await expect(button(previewDialog(page), "Restoring…")).toHaveAttribute(
        "aria-busy",
        "true",
      );
    },
    end: async (page, held) => {
      await held.finish("restoreBackup");
      await expectRestoredOnce(page);
    },
  },
  {
    name: "Save a copy with a password typed and shown",
    open: async (page) => {
      await button(page, "Save a copy…").tap();
      const sheet = copySheet(page);
      await settle(sheet);
      await sheet.getByLabel("Password (optional)").fill(PASSWORD);
      await button(sheet, "Show the password").tap();
      await sheet.getByLabel("Confirm password").fill(PASSWORD);
    },
    isStillOpen: async (page) => {
      const sheet = copySheet(page);
      await expect(sheet.getByLabel("Password (optional)")).toHaveValue(
        PASSWORD,
      );
      await expect(sheet.getByLabel("Confirm password")).toHaveValue(PASSWORD);
      await expect(button(sheet, "Show the password")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(sheet.getByLabel("Confirm password")).toBeFocused();
    },
    end: async (page, held) => {
      await button(copySheet(page), "Save…").tap();
      await held.finish("saveBackupCopy");
      await expect(copySheet(page)).toHaveCount(0);
      expect(asked.copies).toBe(1);
    },
  },
  {
    name: "a copy being saved",
    open: async (page, held) => {
      await button(page, "Save a copy…").tap();
      await settle(copySheet(page));
      await button(copySheet(page), "Save…").tap();
      await held.asked("saveBackupCopy");
    },
    isStillOpen: async (page) => {
      await expect(button(copySheet(page), "Saving…")).toBeVisible();
    },
    end: async (page, held) => {
      await held.finish("saveBackupCopy");
      await expect(copySheet(page)).toHaveCount(0);
      expect(asked.copies).toBe(1);
    },
  },
  {
    name: "a backup under way",
    open: async (page, held) => {
      await button(page, "Back up now").tap();
      await held.asked("backUpNow");
    },
    isStillOpen: async (page) => {
      await expect(button(page, "Backing up…")).toBeVisible();
    },
    end: async (page, held) => {
      await held.finish("backUpNow");
      await expect(page.getByText("Backed up", { exact: true })).toBeVisible();
      expect(asked.backups).toBe(1);
    },
  },
  {
    name: "the choice of how often",
    open: async (page) => {
      await button(page, /^How often/u).tap();
    },
    isStillOpen: async (page) => {
      await expect(
        page.getByRole("dialog", { name: "How often" }),
      ).toBeVisible();
    },
    end: async (page) => {
      const dialog = page.getByRole("dialog", { name: "How often" });
      await dialog.getByRole("radio", { name: "Every week" }).tap();
      await expect(dialog).toHaveCount(0);
      await expect(button(page, /^How often/u)).toContainText("Every week");
    },
  },
];

test.describe(
  "Backups on a phone turned on its side",
  { tag: "@native" },
  () => {
    test.describe("with recent backups", () => {
      const held = sampleAtWork({ backups: "recent", restore: "password" });

      for (const { phone, upright, sideways } of PHONES) {
        test.describe(phone, () => {
          test.use({ viewport: upright });

          test("Settings lists Backups, which opens and stays through a turn", async ({
            page,
          }) => {
            await page.setViewportSize(sideways);
            await page.goto("/settings");
            await expect(backupsRow(page)).toHaveCount(1);
            await backupsRow(page).tap();
            await expect(backupsHeading(page)).toBeVisible();
            await expect(button(page, "Back up now")).toBeEnabled();

            await page.setViewportSize(upright);
            await expect(button(page, "Back up now")).toBeInViewport();
            await page.setViewportSize(sideways);

            await expect(backupsHeading(page)).toBeVisible();
            await expect(page).toHaveURL(/\/settings\/backups$/u);
          });

          for (const scale of [1, LARGEST_TEXT_SCALE]) {
            const percent = `${String(scale * 100)}%`;

            test(`the page fits at ${percent} text, and its last button is in reach`, async ({
              page,
            }) => {
              await setTextScale(page, scale);
              await openBackups(page);

              await page.setViewportSize(sideways);

              expect(await sidewaysOverflow(page)).toEqual([]);
              await button(page, "Save a copy…").scrollIntoViewIfNeeded();
              await expect(button(page, "Save a copy…")).toBeInViewport({
                ratio: 1,
              });
            });

            for (const { name, open, isStillOpen, end } of OPENED) {
              test(`${name} stays through a turn and back at ${percent} text`, async ({
                page,
              }) => {
                await setTextScale(page, scale);
                await openBackups(page);
                await open(page, held);
                await isStillOpen(page);

                for (const way of [sideways, upright, sideways]) {
                  await page.setViewportSize(way);
                  await isStillOpen(page);
                  await expectNothingOverflows(page);
                }

                await expect(page).toHaveURL(/\/settings\/backups$/u);
                await end(page, held);
              });
            }
          }
        });
      }

      for (const { name, open, isStillOpen } of OPENED.filter(
        ({ name: opened }) => opened.includes("password"),
      )) {
        test(`${name} is in reach over the keyboard of a phone on its side at 200% text`, async ({
          page,
        }) => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openBackups(page);
          await open(page, held);
          await page.setViewportSize(SIDEWAYS);
          await isStillOpen(page);

          await page.setViewportSize({ ...SIDEWAYS, height: OVER_KEYBOARD });

          await isStillOpen(page);
          await expectNothingOverflows(page);
        });
      }

      test("Open is not drawn sideways as if it deleted something", async ({
        page,
      }) => {
        await openBackups(page);
        await askForThePassword(page, held);
        await page.setViewportSize(SIDEWAYS);

        const open = button(passwordDialog(page), "Open");
        await expect(open).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(open).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-on-button-plain"),
        );
      });

      test("the words of Restore this backup? grow with the text size sideways", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openBackups(page);
        await preview(page, held);
        await page.setViewportSize(SIDEWAYS);

        await expect(
          previewDialog(page).getByText(/^This replaces/u),
        ).toHaveCSS("font-size", "28px");
      });

      test("Back closes a dialog a turn kept, then leaves the page", async ({
        page,
      }) => {
        await openBackups(page);
        await preview(page, held);
        await page.setViewportSize(SIDEWAYS);
        await expect(previewDialog(page)).toBeVisible();

        await pressBack(page);
        await expect(previewDialog(page)).toHaveCount(0);
        await expect(backupsHeading(page)).toBeVisible();

        await pressBack(page);
        await expect(page).not.toHaveURL(/\/settings\/backups$/u);
      });

      for (const { window, size } of TOO_LARGE) {
        for (const { name, open } of [
          { name: "nothing", open: () => Promise.resolve() },
          ...OPENED,
        ]) {
          test(`the page gives way to Settings in the window of ${window} with ${name} open, and is never empty`, async ({
            page,
          }) => {
            await openBackups(page);
            await open(page, held);
            const emptyFrames = await watchForAnEmptyPage(page);

            await page.setViewportSize(size);

            await expect(page).toHaveURL(/\/settings(\/general)?$/u);
            await expect(backupsHeading(page)).toHaveCount(0);
            await expect(page.getByRole("dialog")).toHaveCount(0);
            await expect(page.getByRole("alertdialog")).toHaveCount(0);
            await expect(
              page.getByRole("link", { name: /Privacy and security/u }).first(),
            ).toBeVisible();
            await expect(backupsRow(page)).toHaveCount(0);
            expect(await emptyFrames()).toEqual([]);
          });

          test(`one Back leaves the Settings that ${window} opened over ${name}`, async ({
            page,
          }) => {
            await page.goto("/");
            await page
              .getByRole("navigation")
              .getByRole("link", { name: "Settings" })
              .tap();
            await expect(page).toHaveURL(/\/settings$/u);
            await backupsRow(page).tap();
            await expect(button(page, "Back up now")).toBeEnabled();
            await open(page, held);
            await page.setViewportSize(size);
            await expect(backupsRow(page)).toHaveCount(0);
            await expect(
              page.getByRole("link", { name: /Privacy and security/u }).first(),
            ).toBeVisible();

            await pressBack(page);

            await expect(page).toHaveURL(/:\d+\/$/u);
          });
        }
      }

      test("a restore goes on once the phone unfolds, and says so with its Undo", async ({
        page,
      }) => {
        await openBackups(page);
        await preview(page, held);
        await button(previewDialog(page), "Restore").tap();
        await held.asked("restoreBackup");

        await page.setViewportSize(TOO_LARGE[0].size);
        await expect(page).toHaveURL(/\/settings$/u);
        await held.finish("restoreBackup");

        await expect(page.getByText("Library restored")).toBeVisible();
        await expect(button(page, "Undo")).toBeVisible();
        expect(asked.restores).toBe(1);
      });

      test("a tablet's keyboard brings no Backups into Settings", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.goto("/settings/general");
        await expect(
          page.getByRole("link", { name: "Storage" }).first(),
        ).toBeVisible();

        const session = await page.context().newCDPSession(page);
        await session.send("Emulation.setDeviceMetricsOverride", {
          width: 1024,
          height: 400,
          screenWidth: 1024,
          screenHeight: 768,
          deviceScaleFactor: 1,
          mobile: true,
        });

        await expect.poll(() => page.evaluate(() => innerHeight)).toBe(400);
        await expect(backupsRow(page)).toHaveCount(0);
      });
    });

    for (const { phone, sideways } of PHONES) {
      for (const screen of SCREENS.filter(({ name }) =>
        name.startsWith("backups "),
      )) {
        test.describe(phone, () => {
          test.use({
            backend: screen.backend("android"),
            viewport: sideways,
          });

          test(`${screen.name} fits at 200% text`, async ({
            page,
            platform,
          }) => {
            test.skip(
              platform !== "android",
              "Backups are on Android phones only",
            );
            await setTextScale(page, LARGEST_TEXT_SCALE);

            await visit(page, screen, "android");

            await expectNothingOverflows(page);
            expect(await iconsOffTheirLine(page)).toEqual([]);
          });
        });
      }
    }

    test.describe("with backups stopped for three days", () => {
      sampleAtWork({ backups: "unreachable" });

      test("Settings says so, and so does Needs attention", async ({
        page,
      }) => {
        await page.clock.setFixedTime(THREE_DAYS_LATER);
        await page.setViewportSize(PHONES[1].sideways);
        await page.goto("/settings");

        await expect(backupsRow(page)).toContainText("Backups stopped");
        await button(page, /^Needs attention/u).tap();

        await expect(page.getByRole("dialog")).toContainText(/backups/iu);
      });
    });

    test.describe("setting up again", () => {
      const held = sampleAtWork({ launch: "first", home: "backups" });

      async function restoreTheNewest(page: Page): Promise<void> {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();
        await held.finish("chooseHomeBackup");
        await held.asked("restoreBackup");
      }

      async function expectGoneOnOnce(page: Page): Promise<void> {
        await held.finish("restoreBackup");
        await expect(
          page.getByRole("heading", { name: "Already have comics or books?" }),
        ).toBeVisible();
        expect(asked.restores).toBe(1);
      }

      for (const { phone, upright, sideways } of PHONES) {
        test(`offers a backup file on ${phone}, and keeps the step through a turn`, async ({
          page,
        }) => {
          await page.setViewportSize(sideways);
          await page.goto("/first-launch");
          await button(page, "I’ve used Omnileaf before").tap();
          const title = page.getByRole("heading", { name: "Welcome back" });

          for (const way of [sideways, upright, sideways]) {
            await page.setViewportSize(way);
            await expect(title).toBeVisible();
          }
        });

        test(`restores the newest backup of the home folder once on ${phone} through a turn`, async ({
          page,
        }) => {
          await page.setViewportSize(sideways);
          await restoreTheNewest(page);

          for (const way of [upright, sideways]) {
            await page.setViewportSize(way);
            await expect(button(page, "Restoring…")).toBeVisible();
          }

          await expectGoneOnOnce(page);
        });
      }

      test("keeps showing the restore of the newest once the phone unfolds", async ({
        page,
      }) => {
        await restoreTheNewest(page);

        await page.setViewportSize(TOO_LARGE[0].size);

        await expect(button(page, "Restoring…")).toBeVisible();
        await expectGoneOnOnce(page);
      });
    });
  },
);
