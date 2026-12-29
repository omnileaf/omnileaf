import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  targetOf,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";

const PAGE_EDGE = 16;
const TEXT_EDGE = 32;
const BAR_BUTTON = 44;
const MAIN_BUTTON_HEIGHT = 50;
const APP_ICON = 100;
const STEP_GLYPH = 48;
const TOUCH_TARGET = 44;
const NARROW_PHONE = { width: 320, height: 700 };
const SMALL_PHONE = { width: 375, height: 667 };
const CLEAR = "rgba(0, 0, 0, 0)";

const HOME = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
} as const;
const COMICS = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location:
    "/private/var/mobile/Library/Mobile Documents/com~apple~CloudDocs/Comics",
  isAvailable: true,
} as const;
const OLD_COMICS = {
  id: "3",
  kind: "linked",
  name: "Old comics",
  location:
    "/private/var/mobile/Library/LiveFiles/com.apple.filesystems.userfsd/USB drive/Old comics",
  isAvailable: false,
} as const;

const HOME_STEP = "Your backups and books are in Files";
const LINK_STEP = "Already have comics or books?";
const CHOICES_STEP = "A few choices";
const EMPTY_STEP = "Your library is empty for now";

type Linked = typeof COMICS | typeof OLD_COMICS;

function firstLaunch(linked: readonly Linked[]): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({ folders: [HOME, ...linked], next: null }),
    missingLibraryFolders: () =>
      linked
        .filter(({ isAvailable }) => !isAvailable)
        .map((folder) => ({
          folder,
          problem: { kind: "missing" },
          hiddenSeries: null,
          isShownAnyway: false,
        })),
    libraryFolderBookCount: () => 38,
    libraryFolderVisibleBookCount: () => 38,
    folderSeriesCount: () => 32,
  };
}

function title(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name });
}

async function goTo(page: Page, step: string): Promise<void> {
  await page.goto("/first-launch");
  await expect(title(page, "Welcome to Omnileaf")).toBeVisible();
  for (const [name, leaveWith] of [
    ["Welcome to Omnileaf", "Get started"],
    [HOME_STEP, "Continue"],
    [LINK_STEP, /^Skip/],
    [CHOICES_STEP, "Continue"],
  ] as const) {
    if (name === step) {
      return;
    }
    await expect(title(page, name)).toBeVisible();
    await page.getByRole("button", { name: leaveWith }).tap();
  }
  await expect(title(page, step)).toBeVisible();
}

function centreOf({ x, width }: { x: number; width: number }): number {
  return x + width / 2;
}

function glyphAbove(page: Page, step: string): Locator {
  return title(page, step).locator("xpath=..").locator("[data-icon]").first();
}

test.describe("first launch on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's own look");
  });

  test.describe("with nothing linked", () => {
    test.use({ backend: firstLaunch([]) });

    test("welcomes on the plain ground with a large icon, bare glyphs and a capsule", async ({
      page,
    }) => {
      await goTo(page, "Welcome to Omnileaf");

      const icon = await boxOf(page.getByRole("main").locator("img"));
      const promises = page.getByRole("main").getByRole("listitem");
      const start = page.getByRole("button", { name: "Get started" });
      const button = await boxOf(start);

      expect([icon.width, icon.height]).toEqual([APP_ICON, APP_ICON]);
      await expect(title(page, "Welcome to Omnileaf")).toHaveCSS(
        "font-size",
        "34px",
      );
      await expect(promises).toHaveCount(3);
      for (const promise of await promises.all()) {
        const glyph = promise.locator("[data-icon]");
        expect((await boxOf(glyph)).width).toBe(32);
        await expect(glyph.locator("xpath=..")).toHaveCSS(
          "background-color",
          CLEAR,
        );
      }
      expect(button.height).toBe(MAIN_BUTTON_HEIGHT);
      expect(button.x).toBe(TEXT_EDGE);
      expect(button.width).toBe(viewportOf(page).width - 2 * TEXT_EDGE);
      await expect(start).toHaveCSS("font-weight", "400");
      expect(
        await start.evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).borderStartStartRadius),
        ),
      ).toBeGreaterThanOrEqual(MAIN_BUTTON_HEIGHT / 2);
    });

    test("goes back through the glass circle of the bar, the count centred beside it", async ({
      page,
    }) => {
      await goTo(page, HOME_STEP);
      const back = page.getByRole("button", { name: "Back", exact: true });
      const circle = await boxOf(back);
      const count = page
        .getByRole("progressbar", { name: "Setting up" })
        .getByText("1 of 3");

      await expect(back).toHaveCSS(
        "background-color",
        await tokenColour(page, "--color-native-bar-button"),
      );
      expect([circle.x, circle.width, circle.height]).toEqual([
        PAGE_EDGE,
        BAR_BUTTON,
        BAR_BUTTON,
      ]);
      expect(centreOf(await boxOf(count))).toBeCloseTo(
        viewportOf(page).width / 2,
        0,
      );
      await expect(
        page.getByRole("progressbar", { name: "Setting up" }).locator("> *"),
      ).toHaveCount(1);

      await back.tap();
      await expect(title(page, "Welcome to Omnileaf")).toBeFocused();
    });

    for (const step of [HOME_STEP, LINK_STEP, CHOICES_STEP]) {
      test(`heads "${step}" with a large bare glyph`, async ({ page }) => {
        await goTo(page, step);
        const glyph = glyphAbove(page, step);

        const box = await boxOf(glyph);
        const heading = title(page, step);

        expect([box.width, box.height]).toEqual([STEP_GLYPH, STEP_GLYPH]);
        expect(centreOf(box)).toBeCloseTo(viewportOf(page).width / 2, 0);
        await expect(heading).toHaveCSS("font-size", "28px");
        await expect(heading).toHaveCSS("line-height", "34px");
      });

      test(`leaves the glyph over "${step}" out at large text and keeps it inside a 320 point screen`, async ({
        page,
      }) => {
        await page.setViewportSize(NARROW_PHONE);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await goTo(page, step);

        await expect(glyphAbove(page, step)).toHaveCount(0);
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    }

    test("sets the home folder and its facts on one plate, the values at the end", async ({
      page,
    }) => {
      await goTo(page, HOME_STEP);
      const plate = page.getByRole("region", { name: "In Files" });

      const box = await boxOf(plate);
      await expect(plate).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-group"),
      );
      expect(box.x).toBe(PAGE_EDGE);
      expect(box.width).toBe(viewportOf(page).width - 2 * PAGE_EDGE);
      await expect(plate.getByRole("term")).toHaveText([
        "Keeps",
        "In the app",
        "Linked books",
      ]);
      for (const value of await plate.getByRole("definition").all()) {
        const { x, width } = await boxOf(value);
        expect(x + width).toBeCloseTo(box.x + box.width - PAGE_EDGE, 0);
        await expect(value).toHaveCSS("text-align", "end");
      }
    });

    test("offers Add a folder as an accent row of the plate, its hint below", async ({
      page,
    }) => {
      await goTo(page, LINK_STEP);
      const folders = page.getByRole("region", { name: "Folders" });
      const add = folders.getByRole("button", { name: "Add a folder" });

      const row = await boxOf(add);
      const hint = await boxOf(
        folders.getByText(/all work\.$/).filter({ visible: true }),
      );

      expect(row.x).toBe(PAGE_EDGE);
      expect(row.width).toBe(viewportOf(page).width - 2 * PAGE_EDGE);
      expect(row.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
      await expect(add).toHaveCSS("text-align", "start");
      await expect(add).toHaveCSS("border-top-width", "0px");
      expect(hint.y).toBeGreaterThan(row.y + row.height);
    });

    test("sets each choice under a grouped heading", async ({ page }) => {
      await goTo(page, CHOICES_STEP);
      const choice = page.getByRole("region", { name: "Appearance" });
      const heading = choice.getByRole("heading", { name: "Appearance" });
      const control = await boxOf(choice.getByRole("radiogroup"));

      await expect(heading).toHaveCSS("font-size", "17px");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      expect(control.x).toBe(PAGE_EDGE);
      expect(control.width).toBe(viewportOf(page).width - 2 * PAGE_EDGE);
    });

    test("marks an empty library with a plain disc, without Back", async ({
      page,
    }) => {
      await goTo(page, EMPTY_STEP);

      await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
      await expect(page.getByRole("progressbar")).toHaveCount(0);
      await expect(glyphAbove(page, EMPTY_STEP).locator("xpath=..")).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-outline"),
      );
    });

    for (const step of [
      "Welcome to Omnileaf",
      HOME_STEP,
      LINK_STEP,
      CHOICES_STEP,
      EMPTY_STEP,
    ]) {
      test(`has no accessibility violations on "${step}"`, async ({ page }) => {
        await goTo(page, step);

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("keeps Welcome to Omnileaf inside a 320 point screen at the largest text", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await goTo(page, "Welcome to Omnileaf");

      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });

  test.describe("with folders linked", () => {
    test.use({ backend: firstLaunch([COMICS, OLD_COMICS]) });

    test("lists the folders and Add a folder on one plate, with Remove a full touch target", async ({
      page,
    }) => {
      await goTo(page, LINK_STEP);
      const folders = page.getByRole("region", { name: "Folders" });
      const list = await boxOf(folders.getByRole("list"));
      const add = await boxOf(
        folders.getByRole("button", { name: "Add a folder" }),
      );
      const remove = folders.getByRole("button", { name: "Remove Comics" });

      expect(add.y).toBeCloseTo(list.y + list.height, 0);
      expect(add.width).toBe(list.width);
      const target = await targetOf(remove);
      expect(target.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
    });

    test("heads the fix for a folder that can't be read in bold", async ({
      page,
    }) => {
      await goTo(page, LINK_STEP);
      await page.getByRole("button", { name: "Continue" }).tap();
      await expect(title(page, CHOICES_STEP)).toBeVisible();
      await page.getByRole("button", { name: "Continue" }).tap();

      await expect(page.getByText("How to fix it")).toHaveCSS(
        "font-weight",
        "600",
      );
    });

    test("keeps Continue on screen while a small phone's step scrolls", async ({
      page,
    }) => {
      await page.setViewportSize(SMALL_PHONE);
      await goTo(page, LINK_STEP);
      const next = page.getByRole("button", { name: "Continue" });

      const { y, height } = await boxOf(next);
      expect(y + height).toBeLessThanOrEqual(SMALL_PHONE.height);

      const guide = page.getByRole("button", {
        name: "How should my folders look?",
      });
      await guide.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      await settle(page.getByRole("main"));
      const last = await boxOf(guide);
      expect(last.y + last.height).toBeLessThanOrEqual((await boxOf(next)).y);
    });
  });
});
