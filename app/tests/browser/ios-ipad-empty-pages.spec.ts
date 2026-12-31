import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const IPAD: FakeBackend = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };
const ICON = 41;
const TITLE = "22px";
const LARGE_BUTTON = 50;
const CENTRE_TOLERANCE = 0.25;

function failure(): never {
  throw new CommandFailure({
    code: "internal",
    message: "the catalog couldn't be read",
  });
}

function gone(): never {
  throw new CommandFailure({
    code: "seriesNotFound",
    message: "no such series",
  });
}

const PAGES = [
  {
    name: "an empty library",
    backend: IPAD,
    path: "/",
    title: "Your library is empty",
    action: "Add a folder",
    fill: "--native-color-button-primary",
  },
  {
    name: "a library that can't be read",
    backend: { ...IPAD, librarySeries: failure },
    path: "/",
    title: "Couldn’t load your library. Try again later.",
    action: "Try again",
    fill: "--native-color-button-secondary",
  },
  {
    name: "a creator without a series",
    backend: { ...IPAD, creatorSeries: () => [] },
    path: "/creator/Nobody",
    title: "No series by Nobody in your library",
    action: "Back to the library",
    fill: "--native-color-button-secondary",
  },
  {
    name: "a series without books",
    backend: { ...new FakeShelf([]).backend(), appInfo: IPAD.appInfo },
    path: `/series/${SERIES_ID}`,
    title: "No books in this series",
    action: "Rescan the folder",
    fill: "--native-color-button-primary",
  },
  {
    name: "a series that isn't in the library",
    backend: { ...IPAD, seriesOverview: gone },
    path: `/series/${SERIES_ID}`,
    title: "This series isn’t in your library",
    action: "Back to the library",
    fill: "--native-color-button-secondary",
  },
] as const;

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function empty(page: Page): Locator {
  return page.locator("[data-slot=empty]").filter({ visible: true }).first();
}

for (const { name, backend, path, title, action, fill } of PAGES) {
  test.describe(name, () => {
    test.use({ backend });

    test("draws a bare accent glyph over large words and a capsule on an iPad", async ({
      page,
    }) => {
      await page.goto(path);
      await expect(empty(page)).toContainText(title);
      const media = empty(page).locator("[data-slot=empty-media]");
      const button = empty(page)
        .getByRole("button", { name: action })
        .or(empty(page).getByRole("link", { name: action }));

      expect((await boxOf(media)).width).toBeCloseTo(ICON, 0);
      await expect(media).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(media).toHaveCSS(
        "color",
        await tokenColour(page, "--color-accent"),
      );
      await expect(empty(page).getByText(title)).toHaveCSS("font-size", TITLE);
      expect((await boxOf(button)).height).toBe(LARGE_BUTTON);
      await expect(button).toHaveCSS(
        "background-color",
        await tokenColour(page, fill),
      );
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}

test.describe("a series that isn't in the library, read aloud", () => {
  test.use({ backend: { ...IPAD, seriesOverview: gone } });

  test("names its own page in the main heading on an iPad", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(
      page.getByRole("main").getByRole("heading", { level: 1 }),
    ).toHaveText("This series isn’t in your library");
  });
});

test.describe("an address that leads nowhere", () => {
  test.use({ backend: IPAD });

  test("stands in the middle of an iPad under its tab bar, with a capsule home", async ({
    page,
  }) => {
    await page.goto("/sample/missing-page");
    const section = page.getByRole("main").locator("section");
    const problem = await boxOf(section);
    const { width, height } = viewportOf(page);
    const title = section.getByRole("heading", { level: 1 });
    const icon = section.locator("svg").first();
    const [glyph, words] = await Promise.all([boxOf(icon), boxOf(title)]);

    expect(glyph.width).toBeCloseTo(ICON, 0);
    expect(glyph.y + glyph.height).toBeLessThanOrEqual(words.y);
    expect(glyph.x + glyph.width / 2).toBeCloseTo(width / 2, 0);
    expect(words.x + words.width / 2).toBeCloseTo(width / 2, 0);
    await expect(title).toHaveCSS("font-size", TITLE);
    await expect(title).toHaveCSS("text-align", "center");
    await expect(icon.locator("xpath=..")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );

    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link"),
    ).toHaveCount(4);
    expect(problem.y).toBeGreaterThan(height * CENTRE_TOLERANCE);
    expect(problem.y + problem.height).toBeLessThan(
      height * (1 - CENTRE_TOLERANCE),
    );
    expect(
      (
        await boxOf(
          page
            .getByRole("main")
            .getByRole("link", { name: "Go to the library" }),
        )
      ).height,
    ).toBe(LARGE_BUTTON);
  });
});

test.describe("a creator whose series can't be read", () => {
  test.use({ backend: { ...IPAD, creatorSeries: failure } });

  test("centres its icon over its words on an iPad", async ({ page }) => {
    await page.goto("/creator/Nobody");
    const words = page.getByRole("heading", {
      name: "Couldn’t load the series by Nobody",
    });
    await expect(words).toHaveCSS("text-align", "center");
    const [icon, title] = await Promise.all([
      boxOf(page.getByRole("alert").locator("[data-icon], svg").first()),
      boxOf(words),
    ]);

    expect(title.y).toBeGreaterThanOrEqual(icon.y + icon.height);
  });
});
