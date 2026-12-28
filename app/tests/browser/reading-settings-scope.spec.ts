import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  MEDIUM_MIN_WIDTH,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_TITLE,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { ReaderChoice } from "./reading-settings-tabs.ts";

const ALL_SERIES_KEY = "omnileaf.readerSettings.all";
const THIS_SERIES_KEY = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const SETTINGS_KEY_PREFIX = "omnileaf.readerSettings.";
const LANDSCAPE = { width: 844, height: 390 };

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

async function openSettings(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const panel =
    viewportOf(page).width >= EXPANDED_MIN_WIDTH
      ? page.getByRole("complementary", { name: "Reading settings" })
      : page.getByRole("dialog", { name: "Reading settings" });
  await expect(panel).toBeVisible();
  await settle(panel);
  return panel;
}

function applyTo(panel: Locator): ReaderChoice {
  return new ReaderChoice(panel, { field: "Apply to" });
}

async function stored(page: Page, key: string): Promise<unknown> {
  const value = await page.evaluate(
    (found) => localStorage.getItem(found),
    key,
  );
  return value === null ? null : JSON.parse(value);
}

function background(panel: Locator, name: string): Locator {
  return panel
    .getByRole("radio", { name: new RegExp(`^${name}`) })
    .filter({ visible: true });
}

async function chooseBackground(panel: Locator, name: string): Promise<void> {
  const choice = background(panel, name);
  await choice.click();
  await expect(choice).toBeChecked();
}

test.describe("Where reading settings apply", { tag: "@native" }, () => {
  test("starts on This series on an Android phone and on All series elsewhere", async ({
    page,
    platform,
  }) => {
    const isAndroidPhone =
      platform === "android" && viewportOf(page).width < MEDIUM_MIN_WIDTH;

    const panel = await openSettings(page);

    await expect(
      applyTo(panel).showing(isAndroidPhone ? "This series" : "All series"),
    ).toBeVisible();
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
      await applyTo(panel).choose("All series");

      await page.reload();
      const again = await openSettings(page);

      await expect(applyTo(again).showing("All series")).toBeVisible();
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
      await applyTo(panel).choose("All series");
      const thisSeriesBefore = await stored(page, THIS_SERIES_KEY);

      await chooseBackground(panel, "White");

      expect(await stored(page, ALL_SERIES_KEY)).toMatchObject({
        background: "white",
      });
      expect(await stored(page, THIS_SERIES_KEY)).toEqual(thisSeriesBefore);
    });

    test("keeps a change made in portrait under This series once the phone is turned", async ({
      page,
    }) => {
      const portrait = viewportOf(page);
      const panel = await openSettings(page);
      await chooseBackground(panel, "Grey");

      await page.setViewportSize(LANDSCAPE);
      const turned = await openSettings(page);

      await expect(applyTo(turned).showing("This series")).toBeVisible();
      await expect(background(turned, "Grey")).toBeChecked();
      await page.setViewportSize(portrait);
      const back = await openSettings(page);
      await expect(background(back, "Grey")).toBeChecked();
    });

    test("keeps a change made in landscape under All series once the phone is turned back", async ({
      page,
    }) => {
      const portrait = viewportOf(page);
      await page.setViewportSize(LANDSCAPE);
      const panel = await openSettings(page);
      await expect(applyTo(panel).showing("All series")).toBeVisible();
      await chooseBackground(panel, "White");

      await page.setViewportSize(portrait);
      const turned = await openSettings(page);

      await expect(applyTo(turned).showing("All series")).toBeVisible();
      await expect(background(turned, "White")).toBeChecked();
    });

    test("stores nothing when the sheet is only opened and closed", async ({
      page,
    }) => {
      const panel = await openSettings(page);

      await page.keyboard.press("Escape");

      await expect(panel).toBeHidden();
      expect(
        await page.evaluate(
          (prefix) =>
            Object.keys(localStorage).filter((key) => key.startsWith(prefix)),
          SETTINGS_KEY_PREFIX,
        ),
      ).toEqual([]);
    });
  },
);
