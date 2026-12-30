import type { Locator, Page } from "@playwright/test";

import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import {
  DEFAULT_BACKEND,
  expect,
  TABLET_ON_ITS_SIDE,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const UPRIGHT_TABLET = { width: 820, height: 1180 };

const ANDROID_COVER_HEIGHT = 56;
const ANDROID_COVER_WIDTH = (ANDROID_COVER_HEIGHT * 2) / 3;
const ANDROID_ROW_HEIGHT = 72;
const IPHONE_ROW_HEIGHT = 92;
const TABLET_ROW_HEIGHT = 101;

const ROW_TITLE_SIZE = { ios: "17px", android: "16px" } as const;
const RULE = {
  ios: { colour: "rgba(60, 60, 67, 0.12)", height: "1px" },
  android: { colour: "rgba(0, 0, 0, 0)", height: "auto" },
} as const;

interface RowLook {
  readonly titleSize: string;
  readonly rule: { readonly colour: string; readonly height: string };
  readonly ruleStart: number;
  readonly titleStart: number;
  readonly edgeWidth: string;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => sampleSeries(6)),
    librarySeriesCount: () => 6,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, display: "list" }),
  },
});

async function firstRowHeight(page: Page): Promise<number | undefined> {
  await page.goto("/");
  const row = rows(page).first().locator("[data-series-id]");
  await expect(row).toBeVisible();
  return (await row.boundingBox())?.height;
}

function rows(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

async function secondRowLook(page: Page): Promise<RowLook> {
  await page.goto("/");
  const row = rows(page).nth(1).locator("[data-series-id]");
  await expect(row).toBeVisible();
  return row.evaluate((element) => {
    const title = element.querySelector("[data-slot=item-title]");
    const rule = getComputedStyle(element, "::after");
    const rowStart = element.getBoundingClientRect().left;
    return {
      titleSize: title === null ? "" : getComputedStyle(title).fontSize,
      rule: { colour: rule.backgroundColor, height: rule.height },
      ruleStart: rowStart + parseFloat(rule.left),
      titleStart: title?.getBoundingClientRect().left ?? Number.NaN,
      edgeWidth: getComputedStyle(element).borderBlockEndWidth,
    };
  });
}

test.describe("the library's list view on a phone", { tag: "@native" }, () => {
  test("sets each row's title as the phone's own list row does", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }

    const look = await secondRowLook(page);

    expect(look.titleSize).toBe(ROW_TITLE_SIZE[platform]);
    expect(look.edgeWidth).toBe("0px");
  });

  test("rules rows apart on an iPhone and leaves them unruled on android", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }

    const look = await secondRowLook(page);

    expect(look.rule).toEqual(RULE[platform]);
    if (platform === "ios") {
      expect(look.ruleStart).toBeCloseTo(look.titleStart, 0);
    }
  });

  test("keeps the android row's cover and height", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await page.goto("/");
    const row = rows(page).first().locator("[data-series-id]");
    await expect(row).toBeVisible();

    const coverBox = await row
      .locator("[data-slot='list-cover']")
      .boundingBox();
    const rowBox = await row.boundingBox();

    expect(coverBox?.width).toBeCloseTo(ANDROID_COVER_WIDTH, 1);
    expect(coverBox?.height).toBeCloseTo(ANDROID_COVER_HEIGHT, 1);
    expect(rowBox?.height).toBeCloseTo(ANDROID_ROW_HEIGHT, 0);
  });

  test("keeps an iPhone row's height", async ({ page, platform }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }

    const height = await firstRowHeight(page);

    expect(height).toBeCloseTo(IPHONE_ROW_HEIGHT, 0);
  });

  test("gives an Android tablet held upright the phone's row", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's tablets take this form");
    await page.setViewportSize(UPRIGHT_TABLET);

    const look = await secondRowLook(page);
    const row = rows(page).first().locator("[data-series-id]");
    const cover = await row.locator("[data-slot='list-cover']").boundingBox();

    expect(look.titleSize).toBe(ROW_TITLE_SIZE.android);
    expect(look.rule).toEqual(RULE.android);
    expect(look.edgeWidth).toBe("0px");
    expect(cover?.width).toBeCloseTo(ANDROID_COVER_WIDTH, 1);
    expect((await row.boundingBox())?.height).toBeCloseTo(
      ANDROID_ROW_HEIGHT,
      0,
    );
  });

  test("keeps a tablet row's height", async ({ page }) => {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);

    const height = await firstRowHeight(page);

    expect(height).toBeCloseTo(TABLET_ROW_HEIGHT, 0);
  });

  test("keeps today's ruled rows on a tablet", async ({ page }) => {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);

    const look = await secondRowLook(page);

    expect(look.edgeWidth).toBe("1px");
  });

  test("keeps the tablet row's cover at its content width plus its edge", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);
    await page.goto("/");
    const cover = rows(page)
      .first()
      .locator("[data-series-id] [data-slot='list-cover']");
    await expect(cover).toBeVisible();

    const box = await cover.boundingBox();
    const sizing = await cover.evaluate(
      (element) => getComputedStyle(element).boxSizing,
    );

    expect(sizing).toBe("content-box");
    expect(box?.width).toBe(54);
  });
});
