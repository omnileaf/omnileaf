import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
  waitForTheBook,
} from "./reader-book.ts";

const TALL_PAGES = tallStripBackend(DEFAULT_BACKEND);

async function openBook(
  page: Page,
  stored: Record<string, string> = {},
): Promise<void> {
  await page.addInitScript(
    (entries) => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      localStorage.setItem("omnileaf.readerGuide.strip", "seen");
      localStorage.setItem(`omnileaf.stripFound.${entries.series}`, "seen");
      for (const [key, value] of Object.entries(entries.stored)) {
        localStorage.setItem(key, value);
      }
    },
    { stored, series: BOOK_SERIES_ID },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
}

function strip(page: Page): Locator {
  return page.locator("[data-strip]");
}

test.describe("Reading settings", () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });

  test("skips Up next from the End of a book section", async ({ page }) => {
    await openBook(page);
    await openSettings(page);
    const endOfBook = page.getByRole("region", { name: "End of a book" });
    const skip = endOfBook.getByRole("switch", { name: "Skip Up next" });
    await expect(skip).toHaveAccessibleDescription(
      "Go straight to the next book.",
    );

    await skip.click();

    expect(
      await page.evaluate(() => localStorage.getItem("omnileaf.skipUpNext")),
    ).toBe("on");
  });

  test("reads the series as a long strip once Long strip is chosen as its reading mode", async ({
    page,
  }) => {
    await openBook(page);
    await openSettings(page);

    await page
      .getByRole("combobox", { name: "Reading mode" })
      .selectOption({ label: "Long strip" });

    await expect(strip(page)).toBeVisible();
  });
});

test.describe("a book of tall pages", () => {
  test.use({ backend: TALL_PAGES });

  test("names the long strip Automatic picked in Reading mode", async ({
    page,
  }) => {
    await openBook(page);
    await openSettings(page);

    await expect(
      page.getByRole("combobox", { name: "Reading mode" }),
    ).toHaveValue("automatic");
    await expect(
      page
        .getByRole("combobox", { name: "Reading mode" })
        .locator("option:checked"),
    ).toHaveText("Automatic (long strip)");
  });

  test("names the long strip under Automatic in the direction menu once a direction is chosen by hand", async ({
    page,
  }) => {
    await openBook(page, {
      [`omnileaf.readingDirection.${BOOK_SERIES_ID}`]: "leftToRight",
    });

    await page
      .getByRole("button", { name: "Left to right", exact: true })
      .press("Enter");

    await expect(
      page.getByRole("menuitemradio", { name: "Automatic (long strip)" }),
    ).not.toBeChecked();
  });

  test("pages through it once Pick paged or long strip for each series is off", async ({
    page,
  }) => {
    await openBook(page, {
      "omnileaf.smartFeatures": JSON.stringify({ choosesReadingMode: false }),
    });

    await expect(page.locator('img[alt="Page 1"]')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
  });
});

test.describe("Settings > Reader", () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });

  test("starts a series with no reading mode of its own in the one chosen for new series", async ({
    page,
  }) => {
    await page.goto("/settings/reading");
    await page
      .getByRole("combobox", { name: "Reading mode", exact: true })
      .selectOption({ label: "Long strip" });

    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);

    await expect(strip(page)).toBeVisible();
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        `omnileaf.readingDirection.${BOOK_SERIES_ID}`,
      ),
    ).toBeNull();
  });

  test.describe("a series whose book says it reads right to left", () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          readingDirection: "rightToLeft",
        }),
      },
    });

    async function chooseForNewSeries(page: Page, mode: string): Promise<void> {
      await page.goto("/settings/reading");
      await page
        .getByRole("combobox", { name: "Reading mode", exact: true })
        .selectOption({ label: mode });
    }

    test("turns to the next page on the left while new series read left to right", async ({
      page,
    }) => {
      await chooseForNewSeries(page, "Left to right");
      await openBook(page);

      const next = page.getByRole("button", { name: "Next page", exact: true });
      const { x, y, width, height } = await boxOf(next);
      expect(x + width).toBeLessThan((page.viewportSize()?.width ?? 0) / 2);
      await page.mouse.click(x + width / 2, y + height / 2);

      await expect(
        page.getByRole("img", { name: "Page 2", exact: true }),
      ).toBeVisible();
      await expect(strip(page)).toHaveCount(0);
    });

    test("stays a long strip while new series read as one", async ({
      page,
    }) => {
      await chooseForNewSeries(page, "Long strip");
      await openBook(page);

      await expect(strip(page)).toBeVisible();
      await expect(page.getByText("Reading right to left")).toHaveCount(0);
    });

    test("names the book's direction under Automatic after another is chosen by hand", async ({
      page,
    }) => {
      await openBook(page, {
        "omnileaf.readingMode.newSeries": "leftToRight",
      });
      await page
        .getByRole("button", { name: "Right to left AUTO" })
        .press("Enter");
      await page
        .getByRole("menuitemradio", { name: "Left to right", exact: true })
        .press("Enter");
      await page
        .getByRole("button", { name: "Left to right", exact: true })
        .press("Enter");
      const automatic = page.getByRole("menuitemradio", {
        name: "Automatic (right to left)",
      });
      await expect(automatic).not.toBeChecked();
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .press("Enter");

      const choice = page.getByRole("combobox", { name: "Reading mode" });
      await expect(choice.locator("option").first()).toHaveText(
        "Automatic (right to left)",
      );
      await choice.selectOption("automatic");
      await expect(
        page.getByRole("button", { name: "Right to left AUTO" }),
      ).toBeAttached();
    });
  });

  test("puts Skip Up next under End of a book", async ({ page }) => {
    await page.goto("/settings/reading");

    await expect(
      page
        .getByRole("region", { name: "End of a book" })
        .getByRole("switch", { name: "Skip Up next" }),
    ).toHaveAccessibleDescription("Go straight to the next book.");
  });

  test("offers Pick paged or long strip for each series among the smart features", async ({
    page,
  }) => {
    await page.goto("/settings/reading");

    await expect(
      page.getByRole("region", { name: "Smart features" }).getByRole("switch", {
        name: "Pick paged or long strip for each series",
      }),
    ).toHaveAccessibleDescription("From its details and pages.");
  });
});
