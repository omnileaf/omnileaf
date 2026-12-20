import type { Locator, Page } from "@playwright/test";

import type { TextZoomPercent } from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const MANY_UNREAD = 128;
const LIBRARY = sampleSeries(6).map((series, index) => ({
  ...series,
  bookCount: index === 0 ? MANY_UNREAD : 4,
  unreadCount: index === 0 ? MANY_UNREAD : 3,
}));
const LARGE_TEXT_ZOOM = 130;
const DEFAULT_TEXT_ZOOM = 100;
const LARGEST_SYSTEM_ZOOM = 200;
const SETTINGS = ["Display", "Covers per row"] as const;

let systemFontScales: FakeChannel<TextZoomPercent> | undefined;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    watchSystemFontScale: (channel) => {
      systemFontScales = channel;
      return null;
    },
  },
});

async function reportSystemFontScale(textZoom: TextZoomPercent): Promise<void> {
  await expect.poll(() => systemFontScales).toBeDefined();
  await systemFontScales?.send(textZoom);
}

/** Android's web view grows only the type at the phone's font size, as `text-size-adjust` does in a mobile Chromium. */
async function zoomTextLikeTheWebView(
  page: Page,
  textZoom: TextZoomPercent,
): Promise<void> {
  await reportSystemFontScale(textZoom);
  await page.addStyleTag({
    content: `html { text-size-adjust: ${String(textZoom)}%; }`,
  });
  await expect(page.locator("html")).toHaveCSS(
    "--shown-text-scale",
    String(textZoom / 100),
  );
}

function libraryGrid(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function columnsOf(grid: Locator): Promise<number> {
  return grid.evaluate(
    (element) =>
      getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .filter((track) => track !== "").length,
  );
}

async function openViewOptions(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "View options" }).click();
  const sheet = page.getByRole("dialog", { name: "View options" });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function gapsUnderNames(sheet: Locator): Promise<number[]> {
  return Promise.all(
    SETTINGS.map(async (name) => {
      const group = await boxOf(sheet.getByRole("radiogroup", { name }));
      const label = await boxOf(sheet.getByText(name, { exact: true }));
      return group.y - (label.y + label.height);
    }),
  );
}

async function expectGroupsUnderNames(sheet: Locator): Promise<void> {
  await expect
    .poll(async () => Math.min(...(await gapsUnderNames(sheet))))
    .toBeGreaterThanOrEqual(0);
}

async function expectGroupsBesideNames(sheet: Locator): Promise<void> {
  await expect
    .poll(async () => Math.max(...(await gapsUnderNames(sheet))))
    .toBeLessThan(0);
}

test.describe("View options at Android's font size", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's font size");
    systemFontScales = undefined;
  });

  test("moves Display and Covers per row under their names when Android's font size is 130%", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(LARGE_TEXT_ZOOM);

    const sheet = await openViewOptions(page);

    await expectGroupsUnderNames(sheet);
  });

  test("keeps Display and Covers per row beside their names at Android's default font size", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);

    const sheet = await openViewOptions(page);

    await expectGroupsBesideNames(sheet);
  });

  test("moves the groups as Android's font size changes, keeping View options open", async ({
    page,
  }) => {
    await page.goto("/");
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);
    const sheet = await openViewOptions(page);
    await expectGroupsBesideNames(sheet);

    await reportSystemFontScale(LARGE_TEXT_ZOOM);
    await expectGroupsUnderNames(sheet);
    await reportSystemFontScale(DEFAULT_TEXT_ZOOM);

    await expectGroupsBesideNames(sheet);
    await expect(sheet).toBeVisible();
  });
});

test.describe(
  "The library grid at Android's font size",
  { tag: "@native" },
  () => {
    const TABLET = { width: 820, height: 1180 };
    const TABLET_COLUMNS = 5;

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's font size");
      systemFontScales = undefined;
    });

    for (const [textZoom, columns, range] of [
      [LARGE_TEXT_ZOOM, 2, "2 to 3 on this phone"],
      [DEFAULT_TEXT_ZOOM, 3, "2 to 4 on this phone"],
    ] as const) {
      test(`fits ${String(columns)} covers a row and offers ${range} when Android's font size is ${String(textZoom)}%`, async ({
        page,
      }) => {
        await page.goto("/");
        await zoomTextLikeTheWebView(page, textZoom);

        await expect.poll(() => columnsOf(libraryGrid(page))).toBe(columns);
        const sheet = await openViewOptions(page);
        await expect(
          sheet.getByText(`now ${String(columns)}`, { exact: false }),
        ).toBeVisible();
        await sheet.getByRole("radio", { name: "Choose" }).click();
        await expect(sheet.getByText(range, { exact: true })).toBeVisible();
      });
    }

    for (const textZoom of [LARGE_TEXT_ZOOM, DEFAULT_TEXT_ZOOM]) {
      test(`keeps a tablet's ${String(TABLET_COLUMNS)} covers a row and its 3 to 8 range when Android's font size is ${String(textZoom)}%`, async ({
        page,
      }) => {
        await page.setViewportSize(TABLET);
        await page.goto("/");
        await zoomTextLikeTheWebView(page, textZoom);

        await expect
          .poll(() => columnsOf(libraryGrid(page)))
          .toBe(TABLET_COLUMNS);
        const sheet = await openViewOptions(page);
        await sheet.getByRole("radio", { name: "Choose" }).click();
        await expect(
          sheet.getByText("3 to 8 on this tablet", { exact: true }),
        ).toBeVisible();
      });
    }
  },
);

test.describe(
  "The library's badge and bar at Android's font size",
  { tag: "@native" },
  () => {
    const BADGE = 16;
    const BAR_AT_DEFAULT = 64;
    const TAB_PADDING = 6;
    const PILL = 32;
    const PILL_TO_LABEL = 4;
    const SUBPIXEL = 0.5;

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's font size");
      systemFontScales = undefined;
    });

    for (const [appScale, textZoom] of [
      [1, DEFAULT_TEXT_ZOOM],
      [1, LARGE_TEXT_ZOOM],
      [1, LARGEST_SYSTEM_ZOOM],
      [2, LARGE_TEXT_ZOOM],
    ] as const) {
      const shown = (appScale * textZoom) / 100;

      test(`keeps a cover's three-digit unread count inside its 16px badge at ${String(shown)}x text`, async ({
        page,
      }) => {
        if (appScale !== 1) {
          await setTextScale(page, appScale);
        }
        await page.goto("/");
        await reportSystemFontScale(textZoom);
        await page.addStyleTag({
          content: `html { text-size-adjust: ${String(textZoom)}%; }`,
        });
        await expect
          .poll(() =>
            page.evaluate(() =>
              Number.parseFloat(
                getComputedStyle(document.documentElement).getPropertyValue(
                  "--shown-text-scale",
                ),
              ),
            ),
          )
          .toBeCloseTo(shown);
        const badge = libraryGrid(page)
          .getByRole("listitem")
          .first()
          .getByText(String(MANY_UNREAD), { exact: true });

        const drawn = await badge.evaluate((element) => {
          const style = getComputedStyle(element);
          const context = document.createElement("canvas").getContext("2d");
          if (context === null) {
            throw new Error("no canvas to measure the digits");
          }
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const digits = context.measureText(element.textContent);
          const box = element.getBoundingClientRect();
          return {
            inkHeight:
              digits.actualBoundingBoxAscent + digits.actualBoundingBoxDescent,
            inkWidth: digits.width,
            tracking: Number.parseFloat(style.letterSpacing),
            height: box.height,
            width: box.width,
          };
        });

        expect(drawn.tracking).toBeCloseTo(0.5 * Math.min(shown, 1.3));
        expect(drawn.height).toBe(BADGE);
        expect(drawn.inkHeight).toBeLessThan(drawn.height);
        expect(drawn.inkWidth).toBeLessThan(drawn.width);
      });
    }

    for (const textZoom of [LARGE_TEXT_ZOOM, DEFAULT_TEXT_ZOOM]) {
      test(`grows the navigation bar so its labels keep 6px under them when Android's font size is ${String(textZoom)}%`, async ({
        page,
      }) => {
        await page.goto("/");
        await zoomTextLikeTheWebView(page, textZoom);
        const navigation = page.getByRole("navigation", { name: "Main" });

        const [bar, label] = await Promise.all([
          boxOf(navigation),
          boxOf(navigation.getByText("Library", { exact: true })),
        ]);

        expect(bar.height).toBeCloseTo(
          Math.max(
            BAR_AT_DEFAULT,
            TAB_PADDING + PILL + PILL_TO_LABEL + label.height + TAB_PADDING,
          ),
          1,
        );
        expect(bar.y + bar.height - (label.y + label.height)).toBeGreaterThan(
          TAB_PADDING - SUBPIXEL,
        );
      });
    }
  },
);
