import type { Page } from "@playwright/test";

import { emitFakeEvent } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import {
  LONG_TITLE,
  STRIP_SERIES_NUMBER,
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

const realNow = Date.now.bind(Date);

/** The sample backend lives in the test's process, so its clock is Node's and the page's has to be held beside it. */
async function holdBothClocksAt(page: Page, at: Date): Promise<void> {
  const started = realNow();
  Date.now = () => at.getTime() + realNow() - started;
  await page.clock.setFixedTime(at);
}

const FIVE_SECONDS_MS = 5000;
const LINK_STEP = 2;
const READY_STEP = 4;
const VOLUME_THREE = sampleBookId(4, 3);
const SERIES_04 = sampleSeriesId(4);

test.describe(
  "The sample library's fifth pass of design content on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      told = page;
      await serveSampleArt(page);
    });

    test.afterEach(() => {
      Date.now = realNow;
    });

    test.describe("with a strip series of thirteen chapters", () => {
      test.use({ backend: sampleAsking({ content: "designs-strip" }) });

      test("offers Chapter 13 after the saved Chapter 12", async ({ page }) => {
        await page.goto(`/read/${sampleBookId(STRIP_SERIES_NUMBER, 12)}`);
        await expect(page.locator("[data-strip]")).toBeVisible();
        await page.getByRole("button", { name: "Show the controls" }).click();

        await expect(
          page.getByRole("link", { name: /^Next chapter: Chapter 13/u }),
        ).toBeVisible();
      });
    });

    test.describe("on a first launch with Comics counting beside Manga", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-first-launch",
          launch: "first",
          folders: "counting",
        }),
      });

      test("lists the two folders, Manga holding 214 books", async ({
        page,
      }) => {
        await goToStep(page, LINK_STEP);

        const rows = page.getByRole("listitem");

        await expect(rows.filter({ hasText: "SD card › Manga" })).toContainText(
          "214 books",
        );
        await expect(
          rows.filter({ hasText: "Internal storage › Comics" }),
        ).toContainText("Counting… 38 so far");
        await expect(
          rows.filter({ hasText: "Internal storage › Books" }),
        ).toHaveCount(0);
      });
    });

    test.describe("on a first launch with a library in one folder and another that cannot be read", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-first-launch-unreadable",
          launch: "first",
          folders: "unreadable",
        }),
      });

      test("lists Comics with 180 series and Old comics as not readable", async ({
        page,
      }) => {
        await goToStep(page, READY_STEP);

        const rows = page.getByRole("listitem");

        await expect(
          rows.filter({ hasText: "Internal storage › Comics" }),
        ).toContainText("180 series · 214 books");
        await expect(
          rows.filter({ hasText: "Internal storage › Old comics" }),
        ).toBeVisible();
        await expect(rows.filter({ hasText: "SD card › Manga" })).toHaveCount(
          0,
        );
      });
    });

    test.describe("on a first launch that picks a home folder to count", () => {
      test.use({
        backend: sampleAsking({
          content: "designs",
          launch: "first",
          homepick: "empty",
          homeread: "counting",
        }),
      });

      test("shows the path the designs name under the home folder, counting", async ({
        page,
      }) => {
        await goToStep(page, 1);
        await page.getByRole("button", { name: /Home folder/u }).click();

        await expect(
          page.getByText("Internal storage › Documents › Omnileaf"),
        ).toBeVisible();
        await expect(page.getByText("Counting… 38 so far")).toBeVisible();
      });
    });

    test.describe("in Settings › Library with the designs' three folders", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-settings-folders",
          folders: "trouble",
        }),
      });

      test("lists Comics with 214 books and Old comics, and blurs 18+ covers", async ({
        page,
      }) => {
        await page.goto("/settings/library");

        await expect(
          page.getByText("214 books", { exact: false }),
        ).toBeVisible();
        await expect(
          page.getByText("Internal storage › Comics", { exact: false }),
        ).toBeVisible();
        await expect(
          page.getByText("Internal storage › Old comics", { exact: false }),
        ).toBeVisible();
        await expect(
          page.getByText("Internal storage › Books", { exact: false }),
        ).toHaveCount(0);
        await expect(page.getByText("Blur covers")).toBeVisible();
      });
    });

    test.describe("with a library that has no downloads", () => {
      test.use({ backend: sampleAsking({ content: "designs-no-downloads" }) });

      test("says Ready to clean up waits for downloads in the filter sheet", async ({
        page,
      }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Sort and filter" }).click();

        const sheet = page.getByRole("dialog");

        await expect(
          sheet.getByText("Ready to clean up appears once you have downloads."),
        ).toBeVisible();
        await expect(
          sheet.getByRole("switch", { name: "Ready to clean up" }),
        ).toHaveCount(0);
      });
    });

    test.describe("with the library the base draws", () => {
      test.use({ backend: sampleAsking({ content: "designs" }) });

      test("still offers Ready to clean up in the filter sheet", async ({
        page,
      }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Sort and filter" }).click();

        await expect(
          page
            .getByRole("dialog")
            .getByRole("switch", { name: "Ready to clean up" }),
        ).toBeVisible();
      });
    });

    test.describe("with volumes that skip numbers", () => {
      test.use({ backend: sampleAsking({ content: "designs-volume-gaps" }) });

      test("continues on Volume 10 and draws the covers in the designs' tones", async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_04}`);

        await expect(
          page.getByRole("region", { name: "Continue" }),
        ).toContainText("Volume 10, page 42 of 190");
        await expect(page.locator('img[src*="covers/4-1-1"]')).toBeAttached();
        await expect(page.locator('img[src*="covers/4-4-4"]')).toBeAttached();
        await expect(page.locator('img[src*="covers/4-2-2"]')).toBeAttached();
      });
    });

    test.describe("with a series split across a missing drive", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-split-series",
          missing: "drive",
          volume6: "present",
        }),
      });

      test("draws the covers in the designs' tones and Volume 5 unread", async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_04}`);

        await expect(page.locator('img[src*="covers/4-1-1"]')).toBeAttached();
        await expect(page.locator('img[src*="covers/4-3-3"]')).toBeAttached();
        await expect(
          page.getByRole("link", { name: /^Volume 5/u }),
        ).toContainText("Unread");
      });
    });

    test.describe("with a search for harbour whose results are partly on the missing drive", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-not-connected-search",
          missing: "drive",
          search: "harbour",
          shownmissing: "anyway",
        }),
      });

      test("finds three series in the designs' order and two chapter titles", async ({
        page,
      }) => {
        await page.goto("/search?q=harbour");

        await expect(page.getByText("Series and books · 3")).toBeVisible();
        await expect(page.getByText("Chapter titles · 2")).toBeVisible();
        await expect(
          page.getByRole("button", {
            name: /Chapter 4 · Salt and Harbour Lights.*Not connected/u,
          }),
        ).toBeVisible();
        const results = await page
          .getByRole("list", { name: "Series found" })
          .getByRole("listitem")
          .allInnerTexts();

        expect(
          results.map(
            (text) => /Sample Series \d+|The Harbour Letters/u.exec(text)?.[0],
          ),
        ).toEqual([
          "Sample Series 04",
          "The Harbour Letters",
          "Sample Series 01",
        ]);
      });
    });

    test.describe("with a page that fails on the page the designs open on", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-reader-problems",
          reader: "page-fails",
        }),
      });

      test("names page 15 when the page couldn’t be shown", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);

        await expect(
          page.getByText("This page couldn’t be shown."),
        ).toBeVisible();
        await expect(
          page.getByText("page 15", { exact: false }).first(),
        ).toBeVisible();
      });
    });

    test.describe("with a page held open on the page the designs open on", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-reader-problems",
          reader: "page-held",
        }),
      });

      test("keeps the loading indicator on page 15", async ({ page }) => {
        await page.clock.install();
        await page.goto(`/read/${VOLUME_THREE}`);

        await expect(page.getByText("Loading page 15")).toBeVisible();
        await page.clock.runFor(FIVE_SECONDS_MS);
        await expect(page.getByText("Loading page 15")).toBeVisible();
      });
    });

    test.describe("with History headed by the long-titled series", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-long-title-history",
          clock: "24h",
        }),
      });

      test("times its short book name 21:40 and lists Series 07 after it", async ({
        page,
      }) => {
        await holdBothClocksAt(page, new Date(2026, 11, 9, 23, 30));
        await page.goto("/history");

        const rows = page.getByRole("listitem");

        await expect(rows.nth(0)).toContainText(LONG_TITLE);
        await expect(rows.nth(0)).toContainText("Volume 3 · page 14 of 192");
        await expect(rows.nth(0)).toContainText("21:40");
        await expect(rows.nth(1)).toContainText("Sample Series 07");
        await expect(rows.nth(1)).toContainText("08:12");
      });
    });
  },
);
