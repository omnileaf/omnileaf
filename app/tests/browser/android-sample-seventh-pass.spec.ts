import type { BrowserContext, Locator, Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import { expect, fakeAppInfo, openFakeApp, test } from "./fixtures.ts";
import { folderRow, goToStep } from "./first-launch-steps.ts";
import { serveSampleArt } from "./screens.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { STAND_IN_SCREENSHOT } from "../../src/lib/sample-library/sample-screenshot.ts";

const REPORT = "/settings/about/report";
const CHANGING = "The screen was still changing. Try again.";
const WEBTOON = sampleSeriesId(7);
const AWAY_CHAPTER = "Chapter 138";

/** Opens the sample as the development server installs it, with its events reaching the page, since a capture waits for the library to be read again. */
async function openSample(
  context: BrowserContext,
  asked: Readonly<Record<string, string>>,
): Promise<Page> {
  const told: { page?: Page } = {};
  const page = await openFakeApp(context, {
    ...sampleBackend(
      scenarioFrom(new URLSearchParams({ ...asked, platform: "android" })),
      {
        emit: (event, payload) => {
          if (told.page !== undefined) {
            void emitFakeEvent(told.page, event, payload).catch(
              () => undefined,
            );
          }
        },
      },
    ),
    appInfo: () => fakeAppInfo("android"),
  });
  told.page = page;
  await serveSampleArt(page);
  return page;
}

function captureControls(page: Page): Locator {
  return page.getByRole("region", { name: "Screenshot for the report" });
}

async function startCapturing(page: Page): Promise<void> {
  await page.goto(REPORT);
  await page.getByRole("button", { name: "Add a screenshot" }).click();
  await expect(
    captureControls(page).getByRole("button", { name: "Capture" }),
  ).toBeFocused();
}

async function captureAndCheck(page: Page): Promise<Locator> {
  await captureControls(page).getByRole("button", { name: "Capture" }).click();
  const check = page.getByRole("dialog", { name: "Check screenshot" });
  await expect(
    check.getByRole("button", { name: "Use screenshot" }),
  ).toBeEnabled();
  return check;
}

function drawnSize(picture: Locator) {
  return picture.evaluate((image: HTMLImageElement) => ({
    width: image.naturalWidth,
    height: image.naturalHeight,
  }));
}

test.describe(
  "The sample library's seventh pass of states on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
    });

    test.describe("with a report's screenshot taken as a stand-in", () => {
      test("checks the stand-in the capture hands over, at a phone capture's size", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs",
          capture: "stand-in",
        });
        await startCapturing(page);

        const check = await captureAndCheck(page);
        const picture = check.getByRole("img", {
          name: "Taken in Screenshot mode",
        });

        await expect(picture).toBeVisible();
        expect(await drawnSize(picture)).toEqual(STAND_IN_SCREENSHOT);
      });

      test("puts the stand-in in the report's row once used", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs",
          capture: "stand-in",
        });
        await startCapturing(page);
        const check = await captureAndCheck(page);

        await check.getByRole("button", { name: "Use screenshot" }).click();

        await expect(
          page.getByRole("button", { name: "Preview screenshot" }),
        ).toBeFocused();
        await expect(
          page.getByRole("button", { name: "Take another" }),
        ).toBeVisible();
        await expect(
          page.getByRole("switch", { name: "Include the screenshot" }),
        ).toBeChecked();
      });

      test("saves the report with the stand-in as an archive in Downloads", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs",
          capture: "stand-in",
        });
        await startCapturing(page);
        const check = await captureAndCheck(page);
        await check.getByRole("button", { name: "Use screenshot" }).click();

        await page.getByRole("button", { name: "Save as a file" }).click();

        await expect(
          page.getByText("In Downloads: omnileaf-report-2026-10-16-142507.zip"),
        ).toBeVisible();
      });

      test("still refuses a screen that keeps changing, as the app does", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs-settings-folders",
          folders: "importing-one",
          capture: "stand-in",
        });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await startCapturing(page);
        await page.getByRole("link", { name: "Settings" }).click();
        await page
          .getByRole("main")
          .getByRole("link", { name: /^Library/u })
          .click();
        await expect(folderRow(page, "Manga")).toContainText(
          "Counting… 38 so far",
        );

        await captureControls(page)
          .getByRole("button", { name: "Capture" })
          .click();

        await expect(page.getByText(CHANGING)).toBeVisible();
        await expect(
          page.getByRole("dialog", { name: "Check screenshot" }),
        ).toHaveCount(0);
      });
    });

    test.describe("with one folder Android is importing", () => {
      test("counts the one folder as it finds books, with none waiting", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs-first-launch",
          launch: "first",
          folders: "importing-one",
        });

        await goToStep(page, 2);

        await expect(folderRow(page, "Comics")).toContainText(
          "Counting… 38 so far",
        );
        await expect(folderRow(page, "Manga")).toContainText("214 books");
        await expect(page.getByText(/Waiting to count/u)).toHaveCount(0);
      });

      test("counts further on when asked for 120 found", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs-first-launch",
          launch: "first",
          folders: "importing-further",
        });

        await goToStep(page, 2);

        await expect(folderRow(page, "Comics")).toContainText(
          "Counting… 120 so far",
        );
      });

      test("lists the folder found empty beside the one being counted in Settings › Library", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs-settings-folders",
          folders: "importing-beside-empty",
        });

        await page.goto("/settings/library");

        await expect(
          page.getByRole("heading", { name: "Old comics looks empty" }),
        ).toBeVisible();
        await expect(folderRow(page, "Manga")).toContainText(
          "Counting… 38 so far",
        );
        await expect(folderRow(page, "Old comics")).toContainText(
          "Looks empty",
        );
        await expect(page.getByText(/Waiting to count/u)).toHaveCount(0);
      });
    });

    test.describe("with the phone's contrast reported", () => {
      for (const level of ["medium", "high"] as const) {
        test(`follows Android's ${level} contrast`, async ({ context }) => {
          const page = await openSample(context, {
            content: "designs",
            systemcontrast: level,
          });

          await page.goto("/settings/accessibility");

          await expect(
            page.getByRole("switch", { name: /^Higher contrast/u }),
          ).toBeChecked();
          await expect(page.locator("html")).toHaveAttribute(
            "data-contrast",
            level,
          );
        });
      }

      test("follows Android's standard contrast", async ({ context }) => {
        const page = await openSample(context, {
          content: "designs",
          systemcontrast: "standard",
        });

        await page.goto("/settings/accessibility");

        await expect(
          page.getByRole("switch", { name: /^Higher contrast/u }),
        ).not.toBeChecked();
        await expect(page.locator("html")).not.toHaveAttribute("data-contrast");
      });
    });

    test.describe("with a chapter that is not connected", () => {
      test("offers Find the folder first in the chapter's sheet", async ({
        context,
      }) => {
        const page = await openSample(context, {
          content: "designs-chapter-not-connected",
          missing: "drive",
        });
        await page.setViewportSize({ width: 390, height: 1300 });
        await page.goto(`/series/${WEBTOON}`);
        await expect(
          page.getByText(/1 of 142 books isn’t connected/u),
        ).toBeVisible();

        await page
          .getByRole("button", { name: `More for ${AWAY_CHAPTER}` })
          .click();
        const sheet = page.getByRole("dialog", { name: AWAY_CHAPTER });

        await expect(
          sheet.locator("button:not([data-sheet-handle])").first(),
        ).toHaveText(/^\s*Find the folder$/u);
        await expect(
          sheet.getByRole("button", { name: "Continue reading" }),
        ).toHaveAttribute("aria-disabled", "true");
        await expect(
          sheet.getByRole("button", { name: "Show the file" }),
        ).toHaveAttribute("aria-disabled", "true");
      });
    });
  },
);
