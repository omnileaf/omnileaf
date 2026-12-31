import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(3);
const WIDE_WINDOW = { width: 1280, height: 800 };
const TYPED = "harbour";
const EDGE_INSET_PX = 6;
const DESKTOPS = [
  "linux",
  "macos",
  "windows",
] as const satisfies readonly Platform[];

interface Place {
  readonly name: string;
  readonly from: (width: number) => number;
}

const PLACES: readonly Place[] = [
  { name: "its start", from: () => EDGE_INSET_PX },
  { name: "its words", from: (width) => width / 2 },
  { name: "its end", from: (width) => width - EDGE_INSET_PX },
];

function field(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Search your library" });
}

async function pointIn(
  page: Page,
  { from }: Place,
): Promise<{ x: number; y: number }> {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("link"),
  ).toHaveCount(LIBRARY.length);
  const box = await boxOf(
    page.locator("[data-slot=input-group]", { has: field(page) }),
  );
  return { x: box.x + from(box.width), y: box.y + box.height / 2 };
}

async function expectTypingSearches(page: Page): Promise<void> {
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(TYPED);
  await expect(page).toHaveURL(new RegExp(`/search\\?q=${TYPED}$`));
  await expect(
    page
      .getByRole("main")
      .getByLabel("Search your library")
      .and(page.locator("input")),
  ).toHaveValue(TYPED);
}

test.use({
  viewport: WIDE_WINDOW,
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: [...LIBRARY], next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

for (const platform of DESKTOPS) {
  test.describe(`the Library's search field on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({ platform });

    for (const place of PLACES) {
      test(`takes a click on ${place.name}`, async ({ page, isMobile }) => {
        test.skip(isMobile, "a mouse, not a finger");
        const { x, y } = await pointIn(page, place);

        await page.mouse.click(x, y);

        await expectTypingSearches(page);
      });
    }
  });
}

test.describe("the Library's search field on a sideways Android tablet", () => {
  testOnlyInItsWebview("android");
  test.use({ platform: "android", hasTouch: true });

  for (const place of PLACES) {
    test(`takes a tap on ${place.name}`, async ({ page }) => {
      const { x, y } = await pointIn(page, place);

      await page.touchscreen.tap(x, y);

      await expectTypingSearches(page);
    });
  }
});
