import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  readerBackend,
  servePages,
} from "./reader-book.ts";

const ALL_SERIES_KEY = "omnileaf.readerSettings.all";
const THIS_SERIES_KEY = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

async function openSettings(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  const panel =
    viewportOf(page).width >= EXPANDED_MIN_WIDTH
      ? page.getByRole("complementary", { name: "Reading settings" })
      : page.getByRole("dialog", { name: "Reading settings" });
  await expect(panel).toBeVisible();
  await settle(panel);
  return panel;
}

function scope(panel: Locator, name: string): Locator {
  return panel.getByRole("radio", { name: new RegExp(`^${name}`) });
}

async function stored(page: Page, key: string): Promise<unknown> {
  const value = await page.evaluate(
    (found) => localStorage.getItem(found),
    key,
  );
  return value === null ? null : JSON.parse(value);
}

async function chooseBackground(panel: Locator, name: string): Promise<void> {
  const background = panel.getByRole("radio", {
    name: new RegExp(`^${name}`),
  });
  await background.click();
  await expect(background).toBeChecked();
}

test.describe("Where reading settings apply", { tag: "@native" }, () => {
  test("starts on This series on an Android phone and on All series elsewhere", async ({
    page,
    platform,
  }) => {
    const isAndroidPhone =
      platform === "android" && viewportOf(page).width < EXPANDED_MIN_WIDTH;

    const panel = await openSettings(page);

    await expect(
      scope(panel, isAndroidPhone ? "This series" : "All series"),
    ).toBeChecked();
  });
});

test.describe(
  "Where reading settings apply on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's default");
    });

    test("keeps All series once it is chosen", async ({ page }) => {
      const panel = await openSettings(page);
      await scope(panel, "All series").click();

      await page.reload();
      const again = await openSettings(page);

      await expect(scope(again, "All series")).toBeChecked();
    });

    test("writes a change under This series to the series alone", async ({
      page,
    }) => {
      const panel = await openSettings(page);
      const allSeriesBefore = await stored(page, ALL_SERIES_KEY);

      await chooseBackground(panel, "Grey");

      expect(await stored(page, THIS_SERIES_KEY)).toMatchObject({
        background: "grey",
      });
      expect(await stored(page, ALL_SERIES_KEY)).toEqual(allSeriesBefore);
    });

    test("writes a change under All series to every series alone", async ({
      page,
    }) => {
      const panel = await openSettings(page);
      await scope(panel, "All series").click();
      const thisSeriesBefore = await stored(page, THIS_SERIES_KEY);

      await chooseBackground(panel, "White");

      expect(await stored(page, ALL_SERIES_KEY)).toMatchObject({
        background: "white",
      });
      expect(await stored(page, THIS_SERIES_KEY)).toEqual(thisSeriesBefore);
    });
  },
);
