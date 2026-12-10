import type { Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import {
  LONG_TITLE,
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { goToStep } from "./first-launch-steps.ts";
import { serveSampleArt } from "./screens.ts";

let told: Page | undefined;

function sampleAsking(asked: Readonly<Record<string, string>>) {
  return sampleBackend(
    scenarioFrom(new URLSearchParams({ ...asked, platform: "android" })),
    {
      emit: (event, payload) => {
        if (told !== undefined) {
          void emitFakeEvent(told, event, payload);
        }
      },
    },
  );
}

async function colourUnder(page: Page, shareDown: number): Promise<string> {
  return page.evaluate((share) => {
    const isClear = (colour: string): boolean =>
      /(,|\/)\s*0\)$|^transparent$/u.test(colour);
    return (
      document
        .elementsFromPoint(window.innerWidth / 2, window.innerHeight * share)
        .map((element) => getComputedStyle(element).backgroundColor)
        .find((colour) => !isClear(colour)) ?? "none"
    );
  }, shareDown);
}

async function readerGround(page: Page): Promise<string> {
  return page
    .getByRole("main")
    .evaluate((reader) => getComputedStyle(reader).backgroundColor);
}

const ABOVE_THE_WORDS = 0.25;

const LINK_STEP = 2;
const READY_STEP = 4;
const VOLUME_THREE = sampleBookId(4, 3);

test.describe(
  "The sample library's fourth pass of states on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      told = page;
      await serveSampleArt(page);
    });

    test.describe("on a first launch with a folder being counted", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-first-launch",
          launch: "first",
          folders: "counting",
        }),
      });

      test("lists the folder with its count so far, beside the one already counted", async ({
        page,
      }) => {
        await goToStep(page, LINK_STEP);

        await expect(page.getByText("Counting… 38 so far")).toBeVisible();
        await expect(
          page
            .getByRole("listitem")
            .filter({ hasText: "Internal storage › Comics" }),
        ).toContainText("Counting… 38 so far");
        await expect(
          page.getByRole("listitem").filter({ hasText: "SD card › Manga" }),
        ).toContainText(/\d+ books?/u);
      });
    });

    test.describe("on a first launch with a scan still running", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-first-launch",
          launch: "first",
          folders: "counting-further",
        }),
      });

      test("says Omnileaf is still finding books, with the count so far", async ({
        page,
      }) => {
        await goToStep(page, READY_STEP);

        await expect(
          page.getByText("Omnileaf is still finding books", { exact: false }),
        ).toBeVisible();
        await expect(page.getByText("Counting… 120 so far")).toBeVisible();
      });
    });

    test.describe("on a first launch with a folder that cannot be read", () => {
      test.use({
        backend: sampleAsking({
          content: "designs",
          launch: "first",
          folders: "unreadable",
        }),
      });

      test("names the folder and says nothing in it changed", async ({
        page,
      }) => {
        await goToStep(page, READY_STEP);

        await expect(
          page.getByRole("heading", { name: "Old comics couldn’t be read" }),
        ).toBeVisible();
        await expect(
          page.getByText(
            "Nothing in it changed. The rest of your library is ready.",
          ),
        ).toBeVisible();
      });
    });

    test.describe("on a first launch with a long home path", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-long-home-path",
          launch: "first",
        }),
      });

      test("draws the whole path on the home step", async ({ page }) => {
        await goToStep(page, 1);

        await expect(
          page.getByText(
            "SD card › Backups › Reading › Omnileaf library (moved from the old phone)",
          ),
        ).toBeVisible();
      });
    });

    test.describe("on a first launch that moves the home folder", () => {
      test.use({
        backend: sampleAsking({
          launch: "first",
          homepick: "empty",
          homeread: "counting",
        }),
      });

      test("counts the books found under the home folder, and goes on counting", async ({
        page,
      }) => {
        await goToStep(page, 1);
        await page.getByRole("button", { name: /Home folder/u }).click();

        await expect(page.getByText("Counting… 38 so far")).toBeVisible();
        await page.waitForTimeout(300);
        await expect(page.getByText("Counting… 38 so far")).toBeVisible();
      });
    });

    test.describe("with a near-white cover on Series 04", () => {
      test.use({
        backend: sampleAsking({ content: "designs-cover-near-white" }),
      });

      test("draws that cover on the series page and nowhere else", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);

        await expect(
          page.locator('img[src*="covers/4-6"]').first(),
        ).toBeAttached();
        await expect(page.locator('img[src*="covers/4-2"]')).toHaveCount(0);
      });
    });

    test.describe("with a library of one category", () => {
      test.use({ backend: sampleAsking({ content: "designs-one-category" }) });

      test("draws no tabs over the twelve series", async ({ page }) => {
        await page.goto("/");

        await expect(
          page.locator("main header [data-slot=series-count]"),
        ).toHaveText("12 series");
        await expect(page.getByRole("tab")).toHaveCount(0);
      });
    });

    test.describe("with a library of one series", () => {
      test.use({ backend: sampleAsking({ content: "designs-one-series" }) });

      test("draws “1 series” and no tabs", async ({ page }) => {
        await page.goto("/");

        await expect(
          page.locator("main header [data-slot=series-count]"),
        ).toHaveText("1 series");
        await expect(page.getByRole("tab")).toHaveCount(0);
      });
    });

    test.describe("with an empty category", () => {
      test.use({
        backend: sampleAsking({ content: "designs-empty-category" }),
      });

      test("says Reading has nothing in it yet", async ({ page }) => {
        await page.goto("/");
        await page.getByRole("tab", { name: "Reading" }).click();

        await expect(page.getByText("Nothing in Reading yet")).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Add series" }),
        ).toBeVisible();
      });
    });

    test.describe("with a series whose books are split across a missing drive", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-split-series",
          missing: "drive",
          volume6: "present",
        }),
      });

      test("says two of its eight books are not connected", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);

        await expect(
          page.getByText(/2 of 8 books aren’t connected/u),
        ).toBeVisible();
        await expect(
          page.getByText(/Volumes 7 and 8 are on a drive/u),
        ).toBeVisible();
      });
    });

    test.describe("with a search result on the missing drive", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-not-connected-search",
          missing: "drive",
          search: "harbour",
          shownmissing: "anyway",
        }),
      });

      test("flags The Harbour Letters as not connected", async ({ page }) => {
        await page.goto("/search?q=harbour");

        await expect(
          page.getByRole("option", {
            name: /The Harbour Letters.*Not connected/u,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: /Salt and Harbour Lights.*Not connected/u,
          }),
        ).toBeVisible();
      });
    });

    test.describe("with a page that fails", () => {
      test.use({
        backend: sampleAsking({ content: "designs", reader: "page-fails" }),
      });

      test("says the page couldn’t be shown and offers Try again and Next page", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);

        await expect(
          page.getByText("This page couldn’t be shown."),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Try again" }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("region", { name: "This page couldn’t be shown." })
            .getByRole("button", { name: "Next page" }),
        ).toBeVisible();
      });

      test("leaves the page that couldn’t be shown on the reader’s black, with no page cell", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);
        await expect(
          page.getByText("This page couldn’t be shown."),
        ).toBeVisible();

        expect(await colourUnder(page, ABOVE_THE_WORDS)).toBe(
          await readerGround(page),
        );
      });
    });

    test.describe("with a page held open", () => {
      test.use({
        backend: sampleAsking({ content: "designs", reader: "page-held" }),
      });

      test("keeps the loading indicator with the page number", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);

        await expect(page.getByText("Loading page 14")).toBeVisible();
        await page.waitForTimeout(500);
        await expect(page.getByText("Loading page 14")).toBeVisible();
      });

      test("leaves the loading page on the reader’s black, with no page cell", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);
        await expect(page.getByText("Loading page 14")).toBeVisible();

        expect(await colourUnder(page, ABOVE_THE_WORDS)).toBe(
          await readerGround(page),
        );
      });
    });

    test.describe("with a book that fails to open", () => {
      test.use({
        backend: sampleAsking({ content: "designs", reader: "open-fails" }),
      });

      test("says the book couldn’t be opened and offers Back to the series and Show the file", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);

        await expect(
          page.getByText("This book couldn’t be opened"),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Back to the series" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Show the file" }),
        ).toBeVisible();
      });
    });

    test.describe("with a series that has nothing related", () => {
      test.use({ backend: sampleAsking({ content: "designs-no-related" }) });

      test("ends the page after the books, with no Also in your library", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);

        await expect(page.getByText("Volume 1").first()).toBeVisible();
        await expect(page.getByText("Also in your library")).toHaveCount(0);
      });
    });

    test.describe("with volumes that skip numbers", () => {
      test.use({ backend: sampleAsking({ content: "designs-volume-gaps" }) });

      test("draws the gap where Volumes 5 and 6 are not in the folder", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);

        await expect(
          page.getByRole("img", {
            name: "Volumes 5 and 6 are not in the folder",
          }),
        ).toBeVisible();
      });
    });

    test.describe("with History headed by the long-titled series", () => {
      test.use({
        backend: sampleAsking({ content: "designs-long-title-history" }),
      });

      test("lists that series first", async ({ page }) => {
        await page.goto("/history");

        await expect(page.getByRole("listitem").first()).toContainText(
          LONG_TITLE,
        );
      });
    });
  },
);
