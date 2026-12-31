import type { Locator, Page } from "@playwright/test";

import { NEW_APP_LOCK } from "../../src/lib/app-lock/app-lock.ts";
import { brokenWords } from "./broken-words.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  MISSING_COMICS,
  setTextScale,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const PHONES_ON_THEIR_SIDE = [
  { width: 915, height: 412 },
  { width: 844, height: 390 },
];
const [PHONE_ON_ITS_SIDE] = PHONES_ON_THEIR_SIDE as [Size, Size];
const PHONE_UPRIGHT = { width: 412, height: 915 };
const TABLET = { width: 1180, height: 820 };
const TABLET_UPRIGHT = { width: 820, height: 1180 };
const UNFOLDED = { width: 673, height: 841 };
const ICON_TOLERANCE = 1;
const TWO_LINES = 2;
const TEXT_SCALES = [1, 1.3, LARGEST_TEXT_SCALE];
const STOPPED_BACKUPS = sampleLibraryOn("android", { backups: "unreachable" });
const FIRST_LAUNCH = sampleLibraryOn("android", { launch: "first" });

function linkedIn(folder: string): FakeBackend {
  const linked = {
    ...MISSING_COMICS.folder,
    name: "Sample Comics",
    location: `/storage/emulated/0/${folder}/Sample Comics`,
    isAvailable: true,
  };
  return {
    ...STOPPED_BACKUPS,
    libraryFolders: () => ({ folders: [linked], next: null }),
  };
}

const FOUR_DAYS_AFTER_THE_LAST_BACKUP = new Date("2026-12-22T16:45:00Z");
const SETTINGS_PAGES = [
  "general",
  "appearance",
  "accessibility",
  "library",
  "backups",
  "privacy",
  "privacy/permissions",
  "privacy/screenshot-mode",
  "storage",
  "advanced",
  "advanced/animations",
  "about",
];

interface Size {
  readonly width: number;
  readonly height: number;
}

test.use({
  backend: STOPPED_BACKUPS,
  timezoneId: "UTC",
  locale: "en-GB",
});

test.beforeEach(async ({ page, platform }) => {
  test.skip(platform !== "android", "Android's window");
  await serveSampleArt(page);
  await page.clock.setFixedTime(FOUR_DAYS_AFTER_THE_LAST_BACKUP);
});

function nameOf({ width, height }: Size): string {
  return `${String(width)} by ${String(height)}`;
}

function percent(scale: number): string {
  return `${String(scale * 100)}%`;
}

function attention(page: Page): Locator {
  return page.getByRole("button", { name: /^Needs attention/u });
}

test.describe("titles beside the Settings list", { tag: "@native" }, () => {
  for (const size of PHONES_ON_THEIR_SIDE) {
    for (const scale of TEXT_SCALES) {
      test(`break between words only at ${percent(scale)} text, ${nameOf(size)}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await setTextScale(page, scale);
        for (const path of SETTINGS_PAGES) {
          await page.goto(`/settings/${path}`);
          const title = page.getByRole("main").getByRole("heading", {
            level: 1,
          });
          await expect(title).toBeVisible();

          expect(await brokenWords(title), path).toEqual([]);
        }
      });
    }
  }
});

test.describe("Needs attention in Settings", { tag: "@native" }, () => {
  interface CardLook {
    readonly words: string;
    readonly fill: string;
    readonly ink: string;
    readonly icons: number;
  }

  function lookOf(card: Locator): Promise<CardLook> {
    return card.evaluate((button) => ({
      words: button.textContent.replaceAll(/\s+/gu, " ").trim(),
      fill: getComputedStyle(button.closest("[data-settings-end]") ?? button)
        .backgroundColor,
      ink: getComputedStyle(button).color,
      icons: button.querySelectorAll("svg, [data-icon]").length,
    }));
  }

  for (const { device, upright, sideways, backend } of [
    {
      device: "phone",
      upright: PHONE_UPRIGHT,
      sideways: PHONE_ON_ITS_SIDE,
      backend: STOPPED_BACKUPS,
    },
    {
      device: "tablet",
      upright: TABLET_UPRIGHT,
      sideways: TABLET,
      backend: {
        ...STOPPED_BACKUPS,
        missingLibraryFolders: () => [MISSING_COMICS],
      },
    },
  ]) {
    test.describe(`on a ${device}`, () => {
      test.use({ backend });

      test("keeps its place, count and look on its side", async ({ page }) => {
        await page.setViewportSize(upright);
        await page.goto("/settings");
        const shownUpright = await lookOf(attention(page));

        await page.setViewportSize(sideways);
        await page.goto("/settings/general");
        const list = page.getByRole("navigation", {
          name: "Settings sections",
        });

        await expect(attention(page)).toHaveCount(1);
        expect(await lookOf(attention(page))).toEqual(shownUpright);
        const card = await boxOf(attention(page));
        const sections = await boxOf(list);
        expect(card.y + card.height).toBeLessThanOrEqual(sections.y);
        expect(card.x).toBeGreaterThanOrEqual(sections.x);
        expect(card.x + card.width).toBeLessThanOrEqual(
          sections.x + sections.width,
        );
      });
    });
  }

  test("opens the list of problems, and takes the focus back once it closes", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await page.goto("/settings/general");

    await attention(page).focus();
    await page.keyboard.press("Enter");
    const problems = page.getByRole("dialog", { name: "Needs attention" });
    await expect(problems).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(problems).toHaveCount(0);
    await expect(attention(page)).toBeFocused();
  });

  for (const scale of TEXT_SCALES) {
    test(`fits the list at ${percent(scale)} text`, async ({ page }) => {
      await page.setViewportSize(PHONE_ON_ITS_SIDE);
      await setTextScale(page, scale);
      await page.goto("/settings/general");
      await expect(attention(page)).toBeVisible();

      expect(await brokenWords(attention(page))).toEqual([]);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  }
});

test.describe("the icon of a folder", { tag: "@native" }, () => {
  /** How far the icon leading a row sits from the centre of its name's first line. */
  async function offItsLine(row: Locator, name: string): Promise<number> {
    const icon = await boxOf(row.locator("[data-icon], svg").first());
    const line = await row
      .getByText(name, { exact: true })
      .first()
      .evaluate((words) => {
        const range = document.createRange();
        range.selectNodeContents(words);
        const first = range.getClientRects()[0] ?? new DOMRect();
        return first.top + first.height / 2;
      });
    return Math.abs(icon.y + icon.height / 2 - line);
  }

  async function linesOf(words: Locator): Promise<number> {
    return words.evaluate((element) =>
      [...element.children].reduce((lines, part) => {
        const line = Number.parseFloat(getComputedStyle(part).lineHeight);
        return lines + Math.round(part.getBoundingClientRect().height / line);
      }, 0),
    );
  }

  async function offItsMiddle(row: Locator, words: Locator): Promise<number> {
    const icon = await boxOf(row.locator("[data-icon], svg").first());
    const block = await boxOf(words);
    return Math.abs(icon.y + icon.height / 2 - (block.y + block.height / 2));
  }

  /** How far the icon sits from where the designs put it: the middle of two lines, or the name's line when there are more. */
  async function offItsPlace(row: Locator, name: string): Promise<number> {
    const words = row
      .getByText(name, { exact: true })
      .first()
      .locator("xpath=..");
    return (await linesOf(words)) <= TWO_LINES
      ? offItsMiddle(row, words)
      : offItsLine(row, name);
  }

  for (const { place, path, backend } of [
    { place: "Settings", path: "/settings/library", backend: STOPPED_BACKUPS },
    { place: "first launch", path: "/first-launch", backend: FIRST_LAUNCH },
  ]) {
    test.describe(`in ${place}`, () => {
      test.use({ backend });

      for (const size of [
        PHONE_UPRIGHT,
        ...PHONES_ON_THEIR_SIDE,
        UNFOLDED,
        TABLET_UPRIGHT,
      ]) {
        for (const scale of TEXT_SCALES) {
          test(`stands where the designs put it at ${percent(scale)} text, ${nameOf(size)}`, async ({
            page,
          }) => {
            await page.setViewportSize(size);
            await setTextScale(page, scale);
            await page.goto(path);
            if (backend === FIRST_LAUNCH) {
              await page.getByRole("button", { name: "Get started" }).click();
            }
            const home = page.getByRole("region", { name: "Home folder" });
            await expect(home).toBeVisible();

            expect(await offItsPlace(home, "Home folder")).toBeLessThanOrEqual(
              ICON_TOLERANCE,
            );
            if (backend === STOPPED_BACKUPS) {
              const linked = page
                .getByRole("region", { name: "Folders" })
                .getByRole("listitem")
                .first();
              expect(
                await offItsPlace(linked, "Sample Comics"),
              ).toBeLessThanOrEqual(ICON_TOLERANCE);
            }
          });
        }
      }
    });
  }
});

test.describe("a linked folder's row", { tag: "@native" }, () => {
  test.use({ backend: linkedIn("Download") });

  test.describe("whose path holds a long word", () => {
    test.use({ backend: linkedIn("BookCollection") });

    test("has its actions below it on a phone on its side", async ({
      page,
    }) => {
      await page.setViewportSize(PHONE_ON_ITS_SIDE);
      await page.goto("/settings/library");
      const row = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem")
        .first();
      const path = row.getByText("BookCollection");
      await expect(path).toBeVisible();

      expect(await brokenWords(row)).toEqual([]);
      const words = await boxOf(path);
      const action = await boxOf(row.getByRole("button").first());
      expect(action.y).toBeGreaterThanOrEqual(words.y + words.height);
    });
  });

  for (const size of [...PHONES_ON_THEIR_SIDE, UNFOLDED, TABLET_UPRIGHT]) {
    for (const scale of TEXT_SCALES) {
      test(`keeps the words of its name and path whole at ${percent(scale)} text, ${nameOf(size)}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await setTextScale(page, scale);
        await page.goto("/settings/library");
        const rows = page
          .getByRole("region", { name: "Folders" })
          .getByRole("listitem");
        await expect(rows.first()).toBeVisible();

        for (const row of await rows.all()) {
          expect(await brokenWords(row)).toEqual([]);
        }
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    }
  }
});

test.describe("the device named", { tag: "@native" }, () => {
  const OTHER = { phone: /\btablet\b/iu, tablet: /\bphone\b/iu };
  const DEVICES = [
    { kind: "phone", held: "upright", screen: PHONE_UPRIGHT },
    { kind: "phone", held: "on its side", screen: PHONE_ON_ITS_SIDE },
    { kind: "tablet", held: "upright", screen: TABLET_UPRIGHT },
    { kind: "tablet", held: "on its side", screen: TABLET },
    {
      kind: "tablet",
      held: "with the app in a narrow window",
      screen: TABLET,
      window: { width: 500, height: 820 },
    },
  ] as const;

  for (const device of DEVICES) {
    const { kind, held, screen } = device;
    test.describe(`on a ${kind} ${held}`, () => {
      test.use({
        screen,
        viewport: "window" in device ? device.window : screen,
      });

      test("is the one in the reader's hand", async ({ page }) => {
        await page.goto("/settings/storage");
        await expect(
          page.getByRole("heading", { name: `On this ${kind}` }),
        ).toBeVisible();

        await page.goto("/settings/privacy");
        const note = page.getByText(/^Nothing leaves this/u);
        await expect(note).toContainText(`this ${kind}`);
        await expect(note).not.toContainText(OTHER[kind]);

        await page.goto("/settings/about/reports");
        await expect(page.getByText(/^Each report has/u)).toContainText(
          `kept on this ${kind}`,
        );
      });

      test("is the one whose own settings Omnileaf starts from", async ({
        page,
      }) => {
        await page.goto("/settings/accessibility");
        const starts = page.getByText(/^Starts from your/u);
        await expect(starts).toHaveCount(4);
        for (const words of await starts.all()) {
          await expect(words).toContainText(`your ${kind}’s`);
        }

        await page.goto("/settings/advanced/animations");
        await expect(page.getByText(/^Reduce motion in your/u)).toContainText(
          `your ${kind}’s settings`,
        );
      });

      test.describe("without a screen lock", () => {
        test.use({
          backend: {
            ...DEFAULT_BACKEND,
            appLock: () => NEW_APP_LOCK,
            turnAppLockOn: () => "noScreenLock",
          },
        });

        test("is the one that needs a screen lock first", async ({ page }) => {
          await page.goto("/settings/privacy/app-lock");
          await page.getByRole("switch", { name: "Lock Omnileaf" }).click();

          await expect(
            page.getByText(`Set a screen lock on this ${kind} first`),
          ).toBeVisible();
        });
      });

      test.describe("when Omnileaf is first opened", () => {
        test.use({ backend: FIRST_LAUNCH });

        test("is the one in the reader's hand", async ({ page }) => {
          await page.goto("/first-launch");
          const words = page.getByRole("main");

          await expect(words).toContainText(
            kind === "phone"
              ? "Your library stays on your phone."
              : "Your library stays on this device.",
          );
          await expect(words).toContainText(
            kind === "phone" ? "stay on this phone" : "stay on this device",
          );
          await expect(words).not.toContainText(
            kind === "phone" ? "this device" : /\bphone\b/iu,
          );
        });

        test("is the one a backup file is chosen from", async ({ page }) => {
          test.skip(
            kind === "tablet" && !("window" in device),
            "a tablet's own width offers no backups yet",
          );
          await page.goto("/first-launch");
          await page
            .getByRole("button", { name: "I’ve used Omnileaf before" })
            .click();

          await expect(
            page.getByText(`From this ${kind}, a USB stick or a cloud folder`),
          ).toBeVisible();
        });
      });
    });
  }

  test.describe("in Backups, on a tablet with the app in a narrow window", () => {
    test.use({
      screen: TABLET,
      viewport: { width: 500, height: 820 },
      backend: sampleLibraryOn("android", {
        backups: "recent",
        backupnow: "full",
      }),
    });

    test("is the tablet", async ({ page }) => {
      await page.goto("/settings/backups");
      await page.getByRole("button", { name: "Back up now" }).click();
      await expect(
        page.getByText("Couldn’t back up. This tablet is out of space."),
      ).toBeVisible();

      await page.getByRole("button", { name: "Restore…" }).click();
      await expect(page.getByRole("alertdialog")).toContainText(
        "Library settings on this tablet.",
      );
    });
  });

  test("is the phone for covers per row, whichever way it is held", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await page.goto("/");
    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("radio", { name: "Choose" }).click();

    await expect(
      page.getByText(/^\d+ to \d+ on this phone$/u).filter({ visible: true }),
    ).toHaveCount(1);
  });
});
