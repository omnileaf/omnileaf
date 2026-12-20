import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  adding,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { folderRow, goToStep, openFolderGuide } from "./first-launch-steps.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "Internal storage › Documents › Omnileaf",
  isAvailable: true,
};

const LINK_STEP = 2;
const LINK_HEADING = "Already have comics or books?";
const GUIDE_HEADING = "How folders are read";
const BAR_TITLE_SIZE = "22px";
const BAR_TITLE_LINE = "28px";
const HERO_ICON_SIZE = 32;
const PLAIN_BUTTON_WEIGHT = "500";
const TRANSPARENT = "rgba(0, 0, 0, 0)";

const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "Internal storage › Comics",
  isAvailable: true,
};
const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "SD card › Manga",
  isAvailable: true,
};
const LONG_PLACE =
  "SD card › Backups › Reading › Sample Comics From A Drive With A Long Name › Volumes";
const ROW_TITLE_SIZE = "16px";
const ROW_DETAIL_SIZE = "14px";
const REGULAR_WEIGHT = "400";
const SPINNER_SIZE = 16;
const LARGE_TEXT_SCALE = 1.3;
const BUTTON_LABEL_SIZE = 16;
const BUTTON_LABEL_WEIGHT = "500";
const HEADLINE_SIZE = "28px";
const HEADLINE_LINE = "36px";
const LEDE_SIZE = "14px";
const LEDE_LINE = "20px";
const LEDE_MAX_WIDTH = 320;

let linked: WireFolder[] = [HOME];
let endScan: () => void = () => undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({ folders: [...linked], next: null }),
    libraryFolderVisibleBookCount: (id) => (id === MANGA.id ? 214 : 0),
    addLibraryFolder: adding(async (report) => {
      const ended = new Promise<void>((resolve) => {
        endScan = resolve;
      });
      await report({
        stage: "adding",
        name: COMICS.name,
        location: COMICS.location,
      });
      await report({ stage: "finding", found: 38 });
      await ended;
      linked = [...linked, COMICS];
      return {
        name: COMICS.name,
        series: 3,
        books: 38,
        unreadableBooks: 0,
        unsupportedBooks: 0,
        unreadableFolders: 0,
      };
    }),
  },
});

test.beforeEach(() => {
  linked = [HOME, MANGA];
  endScan = () => undefined;
});

test.afterEach(() => {
  endScan();
});

async function goToTheLinkStep(page: Page): Promise<void> {
  await goToStep(page, LINK_STEP);
  await expect(
    page.getByRole("heading", { level: 1, name: LINK_HEADING }),
  ).toBeVisible();
}

test.describe(
  "the link folders step on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's setup steps");
    });

    test("sets the step icon bare over the headline, in the accent, with no round badge", async ({
      page,
    }) => {
      await goToTheLinkStep(page);
      const hero = page
        .getByRole("heading", { level: 1, name: LINK_HEADING })
        .locator("xpath=preceding-sibling::*[1]");
      const icon = hero.locator("svg, [data-icon]");

      const box = await icon.boundingBox();

      expect([box?.width, box?.height]).toEqual([
        HERO_ICON_SIZE,
        HERO_ICON_SIZE,
      ]);
      await expect(icon).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      await expect(hero.locator("span").first()).toHaveCSS(
        "background-color",
        TRANSPARENT,
      );
    });

    test("sets the headline at 28 over 36 in regular weight", async ({
      page,
    }) => {
      await goToTheLinkStep(page);
      const headline = page.getByRole("heading", {
        level: 1,
        name: LINK_HEADING,
      });

      await expect(headline).toHaveCSS("font-size", HEADLINE_SIZE);
      await expect(headline).toHaveCSS("line-height", HEADLINE_LINE);
      await expect(headline).toHaveCSS("font-weight", REGULAR_WEIGHT);
    });

    test("sets the lede at 14 over 20, no wider than 320", async ({ page }) => {
      await goToTheLinkStep(page);
      const lede = page
        .getByRole("heading", { level: 1, name: LINK_HEADING })
        .locator("xpath=following-sibling::p[1]");

      await expect(lede).toHaveCSS("font-size", LEDE_SIZE);
      await expect(lede).toHaveCSS("line-height", LEDE_LINE);
      expect((await boxOf(lede)).width).toBeLessThanOrEqual(LEDE_MAX_WIDTH);
    });

    test("sets Skip as a plain text button in the accent", async ({ page }) => {
      await goToTheLinkStep(page);
      const skip = page.getByRole("button", { name: /^Skip/ });

      await expect(skip).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      await expect(skip).toHaveCSS("font-weight", PLAIN_BUTTON_WEIGHT);
      await expect(skip).toHaveCSS("background-color", TRANSPARENT);
    });

    async function startCounting(page: Page): Promise<void> {
      await goToTheLinkStep(page);
      await page.getByRole("button", { name: "Add a folder" }).click();
      await page
        .getByRole("alertdialog", { name: "Pick a folder" })
        .getByRole("button", { name: "Continue" })
        .click();
      await expect(page.getByText("Counting… 38 so far")).toBeVisible();
    }

    test("lists each folder as a three-line item: its name, where it is, then how many books", async ({
      page,
    }) => {
      await goToTheLinkStep(page);
      const row = folderRow(page, MANGA.name);

      const name = await boxOf(row.getByText(MANGA.name, { exact: true }));
      const place = await boxOf(row.getByText(MANGA.location));
      const count = await boxOf(row.getByText("214 books"));

      expect(place.y).toBeGreaterThanOrEqual(name.y + name.height);
      expect(count.y).toBeGreaterThanOrEqual(place.y + place.height);
      await expect(row.getByText(MANGA.name, { exact: true })).toHaveCSS(
        "font-size",
        ROW_TITLE_SIZE,
      );
      await expect(row.getByText(MANGA.name, { exact: true })).toHaveCSS(
        "font-weight",
        REGULAR_WEIGHT,
      );
      await expect(row.getByText(MANGA.location)).toHaveCSS(
        "font-size",
        ROW_DETAIL_SIZE,
      );
      await expect(row.getByText("214 books")).toHaveCSS(
        "font-size",
        ROW_DETAIL_SIZE,
      );
    });

    test("draws the folder icon bare, level with the name, with no tile behind it", async ({
      page,
    }) => {
      await goToTheLinkStep(page);
      const row = folderRow(page, MANGA.name);
      const glyph = row.locator("[data-icon=folder]");

      const icon = await boxOf(glyph);
      const name = await boxOf(row.getByText(MANGA.name, { exact: true }));

      await expect(row.locator("[data-slot=item-media]")).toHaveCount(0);
      await expect(glyph.locator("xpath=..")).toHaveCSS(
        "background-color",
        TRANSPARENT,
      );
      expect(icon.y).toBeLessThanOrEqual(name.y + name.height);
    });

    test("rules a line between the rows inside one outlined container", async ({
      page,
    }) => {
      linked = [HOME, COMICS, MANGA];
      await goToTheLinkStep(page);
      const rows = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem");

      await expect(rows.nth(0)).toHaveCSS("border-bottom-width", "0px");
      await expect(rows.nth(1)).toHaveCSS("border-bottom-width", "0px");
      expect(
        await rows
          .nth(1)
          .evaluate((row) => [
            getComputedStyle(row, "::before").top,
            getComputedStyle(row, "::before").borderTopWidth,
          ]),
      ).toEqual(["0px", "1px"]);
      const container = rows.nth(1).locator("xpath=..");
      await expect(container).toHaveCSS("border-top-width", "0px");
      expect(
        await container.evaluate((list) => getComputedStyle(list).boxShadow),
      ).toContain("0px 0px 0px 1px inset");
    });

    test("wraps a long place onto more lines inside the page", async ({
      page,
    }) => {
      linked = [HOME, { ...MANGA, location: LONG_PLACE }];
      await goToTheLinkStep(page);

      const place = await boxOf(
        folderRow(page, MANGA.name).getByText(LONG_PLACE),
      );

      expect(place.height).toBeGreaterThan(20);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });

    test("lists the folder being counted first, above the folders already linked", async ({
      page,
    }) => {
      await startCounting(page);
      const rows = page
        .getByRole("region", { name: "Folders" })
        .getByRole("listitem");

      await expect(rows.first()).toContainText(COMICS.name);
      await expect(rows.last()).toContainText(MANGA.name);
    });

    test("shows no finding toast while the folder is counted", async ({
      page,
    }) => {
      await startCounting(page);

      await expect(page.getByText("Finding books")).toHaveCount(0);
    });

    test("counts a folder in its own row with a small indicator, over the folders already linked", async ({
      page,
    }) => {
      await startCounting(page);
      const row = folderRow(page, COMICS.name);
      const indicator = row.locator("[data-slot=spinner]");

      await expect(indicator).toHaveCSS("width", `${String(SPINNER_SIZE)}px`);
      await expect(row.getByText(COMICS.location)).toBeVisible();
      await expect(row.getByRole("button", { name: /Remove/ })).toHaveCount(0);
    });

    test("sets the step's buttons in a medium 16px label that grows with the text size", async ({
      page,
    }) => {
      await setTextScale(page, LARGE_TEXT_SCALE);
      await goToTheLinkStep(page);

      for (const name of ["Add a folder", "Continue", /^Skip/]) {
        const button = page.getByRole("button", { name });
        await expect(button).toHaveCSS(
          "font-size",
          `${String(BUTTON_LABEL_SIZE * LARGE_TEXT_SCALE)}px`,
        );
        await expect(button).toHaveCSS("font-weight", BUTTON_LABEL_WEIGHT);
      }
    });

    test.describe("the folder guide from the folder step", () => {
      test("opens How folders are read with the example folder as a tree", async ({
        page,
      }) => {
        await goToTheLinkStep(page);

        await openFolderGuide(page);

        await expect(
          page.getByRole("list", { name: "An example folder" }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { level: 1, name: LINK_HEADING }),
        ).toHaveCount(0);
      });

      test("titles the guide in a top bar beside Back, with no step progress", async ({
        page,
      }) => {
        await goToTheLinkStep(page);
        await openFolderGuide(page);
        const bar = page.getByRole("main").locator("header");

        const title = bar.getByRole("heading", {
          level: 1,
          name: GUIDE_HEADING,
        });

        await expect(bar.getByRole("button", { name: "Back" })).toBeVisible();
        await expect(title).toHaveCSS("font-size", BAR_TITLE_SIZE);
        await expect(title).toHaveCSS("line-height", BAR_TITLE_LINE);
        await expect(title).toHaveCSS("font-weight", REGULAR_WEIGHT);
        await expect(page.getByRole("progressbar")).toHaveCount(0);
        await expect(page.getByRole("main").locator("footer")).toHaveCount(0);
      });

      test("Back returns to the folder step with the linked folder still listed", async ({
        page,
      }) => {
        await goToTheLinkStep(page);
        await openFolderGuide(page);

        await page
          .getByRole("main")
          .getByRole("button", { name: "Back", exact: true })
          .click();

        await expect(
          page.getByRole("heading", { level: 1, name: LINK_HEADING }),
        ).toBeFocused();
        await expect(folderRow(page, MANGA.name)).toBeVisible();
      });

      test("the system back returns to the folder step, not the one before it", async ({
        page,
      }) => {
        await goToTheLinkStep(page);
        await openFolderGuide(page);

        await page.goBack();

        await expect(
          page.getByRole("heading", { level: 1, name: LINK_HEADING }),
        ).toBeVisible();
        await expect(folderRow(page, MANGA.name)).toBeVisible();
      });

      test("keeps a folder being added while the guide is open", async ({
        page,
      }) => {
        await startCounting(page);
        await openFolderGuide(page);

        await page.goBack();

        await expect(page.getByText("Counting… 38 so far")).toBeVisible();
        endScan();
        await expect(folderRow(page, COMICS.name)).toBeVisible();
      });
    });
  },
);
