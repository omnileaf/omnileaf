import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  openLongStrip,
  pressControl,
  tallStripBackend,
  tapForTheControls,
} from "./reader-book.ts";
import {
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const SHARED_KEY = "omnileaf.readerSettings.all";
const SERIES_KEY = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const ANDROID_TABLET = { width: 900, height: 1200 } as const;

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

interface StoredSpeeds {
  readonly shared: number;
  readonly series?: number;
}

async function openStrip(page: Page, speeds: StoredSpeeds): Promise<void> {
  const shared = { autoScrollSpeed: "set", screensPerMinute: speeds.shared };
  const own =
    speeds.series === undefined
      ? {}
      : { [SERIES_KEY]: JSON.stringify({ screensPerMinute: speeds.series }) };
  await openLongStrip(page, { [SHARED_KEY]: JSON.stringify(shared), ...own });
}

async function openSpeed(page: Page): Promise<Locator> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Controls");
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .getByRole("region", { name: "Auto scroll" });
}

function savedFor(speed: Locator): ReaderChoice {
  return new ReaderChoice(speed, { field: "Save the speed for" });
}

function speedIn(text: string | null): unknown {
  const stored: unknown = JSON.parse(text ?? "{}");
  return typeof stored === "object" &&
    stored !== null &&
    "screensPerMinute" in stored
    ? stored.screensPerMinute
    : undefined;
}

async function storedSpeeds(
  page: Page,
): Promise<{ shared: unknown; series: unknown }> {
  const stored = await page.evaluate(
    ({ sharedKey, seriesKey }) => ({
      shared: localStorage.getItem(sharedKey),
      series: localStorage.getItem(seriesKey),
    }),
    { sharedKey: SHARED_KEY, seriesKey: SERIES_KEY },
  );
  return { shared: speedIn(stored.shared), series: speedIn(stored.series) };
}

test.describe(
  "The long strip's auto scroll speed on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's reading settings sheet");
    });

    test("saves a new speed for this series only, as its line says", async ({
      page,
    }) => {
      await openStrip(page, { shared: 3 });
      const speed = await openSpeed(page);

      await expect(savedFor(speed).showing("This series")).toBeVisible();
      await expect(speed).toContainText(
        `Saved for ${BOOK_SERIES_TITLE} only. 1 to 12 screens a minute.`,
      );
      await speed.getByRole("slider", { name: "Screens a minute" }).focus();
      await page.keyboard.press("ArrowRight");

      await expect(speed).toContainText("Screens a minute: 4");
      expect(await storedSpeeds(page)).toEqual({ shared: 3, series: 4 });
    });

    test("saves the speed for every series once All series is chosen", async ({
      page,
    }) => {
      await openStrip(page, { shared: 3, series: 5 });
      const speed = await openSpeed(page);

      await savedFor(speed).choose("All series");

      await expect(speed).toContainText(
        "Saved for every series. 1 to 12 screens a minute.",
      );
      expect(await storedSpeeds(page)).toEqual({
        shared: 5,
        series: undefined,
      });
    });

    test("goes back to every series' speed with Use the default", async ({
      page,
    }) => {
      await openStrip(page, { shared: 3, series: 7 });
      const speed = await openSpeed(page);
      await expect(speed).toContainText("Screens a minute: 7");

      await speed.getByRole("button", { name: "Use the default (3)" }).click();

      await expect(speed).toContainText("Screens a minute: 3");
      expect(await storedSpeeds(page)).toEqual({
        shared: 3,
        series: undefined,
      });
    });

    test("keeps All series chosen when the speed opens again", async ({
      page,
    }) => {
      await openStrip(page, { shared: 3, series: 5 });
      await savedFor(await openSpeed(page)).choose("All series");
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("dialog", { name: "Reading settings" }),
      ).toBeHidden();

      await tapForTheControls(page);
      const speed = await openSpeed(page);

      await expect(savedFor(speed).showing("All series")).toBeVisible();
      await expect(speed).toContainText("Saved for every series.");
    });

    for (const { own, speeds, shown } of [
      { own: "no speed of its own", speeds: { shared: 3 }, shown: 3 },
      { own: "its own speed", speeds: { shared: 3, series: 5 }, shown: 5 },
    ]) {
      test(`changes the speed from an Android tablet's toolbar for this series only when it has ${own}`, async ({
        page,
      }) => {
        await page.setViewportSize(ANDROID_TABLET);
        await openStrip(page, speeds);
        await page.getByRole("button", { name: "Show the controls" }).click();
        await pressControl(
          page.getByRole("button", { name: "Start auto scroll" }),
        );
        const bar = page.getByRole("toolbar", { name: "Auto scroll" });

        await bar
          .getByRole("button", {
            name: `Auto scroll speed, ${String(shown)} screens a minute`,
          })
          .click();
        const speed = page.getByRole("dialog", { name: "Auto scroll speed" });
        await speed.getByRole("slider", { name: "Screens a minute" }).focus();
        await page.keyboard.press("ArrowRight");

        await expect(speed).toContainText(
          `Screens a minute: ${String(shown + 1)}`,
        );
        expect(await storedSpeeds(page)).toEqual({
          shared: 3,
          series: shown + 1,
        });
        await page.goBack();
        await expect(bar).toContainText(
          `${String(shown + 1)} screens a minute`,
        );
      });
    }

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations with the speed showing in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openStrip(page, { shared: 3, series: 5 });
        const speed = await openSpeed(page);
        await speed
          .getByRole("button", { name: "Use the default (3)" })
          .scrollIntoViewIfNeeded();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
