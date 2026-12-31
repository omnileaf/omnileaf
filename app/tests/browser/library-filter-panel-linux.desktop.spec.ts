import type { Locator, Page } from "@playwright/test";

import type {
  LibraryCategory,
  LibraryListing,
} from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(200);
const CATEGORIES = [
  { id: "shelf", name: "Shelf" },
  { id: "later", name: "Later" },
] as LibraryCategory[];
const PANEL = 368;
const NARROW_PANEL = 340;
const COVERS_BESIDE_PANEL = 4;
const ROW = 60;
const ALIGNED = 1;
const LARGE = 2;
const ADULT_HINT = "Adult age rating, or marked by hand.";
const FILTERED: LibraryListing = {
  ...NEW_LIBRARY_LISTING,
  filter: {
    ...NEW_LIBRARY_LISTING.filter,
    formats: ["manga"],
    languages: ["ja", "en", "fr", "de"],
    tags: ["sea", "slice of life", "seinen"],
  },
};

let kept: LibraryListing = NEW_LIBRARY_LISTING;

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  libraryCategories: () => CATEGORIES,
  libraryFilterChoices: () => ({
    formats: ["comic", "manga"],
    languages: ["ja", "en", "fr", "de"],
    tags: ["slice of life", "seinen", "sea", "space"],
    ratesAdult: true,
    keepsBookmarks: true,
    smart: ["quickReads", "forgotten", "duplicates"],
  }),
  libraryListing: () => kept,
  setLibraryListing: (listing) => {
    kept = listing;
    return null;
  },
};

testOnlyInItsWebview("linux");
test.use({
  platform: "linux",
  viewport: { width: 1280, height: 800 },
  backend: BACKEND,
});

test.beforeEach(() => {
  kept = NEW_LIBRARY_LISTING;
});

function header(page: Page): Locator {
  return page.locator("[data-page-toolbar]");
}

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function filtersInUse(page: Page): Locator {
  return page.getByRole("list", { name: "Filters in use" });
}

async function openPanel(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem").first()).toBeVisible();
  await header(page)
    .getByRole("button", { name: /^Sort and filter/u })
    .click();
  const panel = page.getByRole("complementary", { name: "Sort and filter" });
  await expect(panel).toBeVisible();
  await settle(panel);
  return panel;
}

async function footOf(part: Locator): Promise<number> {
  const { y, height } = await boxOf(part);
  return y + height;
}

test("fills the window beside the page, from its header down", async ({
  page,
}) => {
  const panel = await boxOf(await openPanel(page));

  expect(panel.width).toBe(PANEL);
  expect(panel.x + panel.width).toBeCloseTo(1280, 0);
  expect(Math.abs(panel.y - (await footOf(header(page))))).toBeLessThanOrEqual(
    ALIGNED,
  );
  expect(panel.y + panel.height).toBeCloseTo(800, 0);
});

test("stands level with the category tabs, which end before it", async ({
  page,
}) => {
  const panel = await boxOf(await openPanel(page));

  const tabs = await boxOf(page.getByRole("tablist", { name: "Categories" }));
  expect(tabs.y).toBeGreaterThan(panel.y);
  expect(tabs.x + tabs.width).toBeLessThan(panel.x);
});

test("leaves room for four covers in a row", async ({ page }) => {
  await openPanel(page);

  const covers = seriesList(page).getByRole("listitem");
  const tops = await Promise.all(
    Array.from(
      { length: COVERS_BESIDE_PANEL + 1 },
      async (_, index) => (await boxOf(covers.nth(index))).y,
    ),
  );
  expect(tops.filter((top) => top === tops[0])).toHaveLength(
    COVERS_BESIDE_PANEL,
  );
});

test("is narrower in a small window, where two covers still fit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });

  const panel = await boxOf(await openPanel(page));

  expect(panel.width).toBe(NARROW_PANEL);
  const covers = seriesList(page).getByRole("listitem");
  expect((await boxOf(covers.nth(0))).y).toBe((await boxOf(covers.nth(1))).y);
});

test("stays in place as the covers scroll", async ({ page }) => {
  const panel = await openPanel(page);
  const before = await boxOf(panel);

  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = 600;
  });

  await expect
    .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
    .toBeGreaterThan(0);
  expect(await boxOf(panel)).toEqual(before);
});

test("rules off its title and heads its parts in small grey words", async ({
  page,
}) => {
  const panel = await openPanel(page);
  const title = panel.getByRole("heading", { name: "Sort and filter" });
  const muted = await tokenColour(page, "--color-muted");

  await expect(title.locator("..")).toHaveCSS("border-bottom-width", "1px");
  for (const name of ["Sort", "Filter", "Smart filters"]) {
    const heading = panel.getByRole("heading", { name, exact: true });
    await expect(heading).toHaveCSS("color", muted);
    await expect(heading).toHaveCSS("font-size", "14px");
  }
});

test("sets 18+ and Bookmarked on one row each, with their choices beside them", async ({
  page,
}) => {
  const panel = await openPanel(page);

  for (const name of ["18+", "Bookmarked"]) {
    const label = panel.getByText(name, { exact: true });
    const choices = panel.getByRole("group", { name });
    const row = label.locator("..");
    await choices.scrollIntoViewIfNeeded();
    const labelBox = await boxOf(label);
    const choicesBox = await boxOf(choices);
    expect((await boxOf(row)).height).toBeCloseTo(ROW, 0);
    expect(labelBox.x + labelBox.width).toBeLessThan(choicesBox.x);
    expect(labelBox.y).toBeGreaterThan(choicesBox.y);
  }
});

test("says what counts as 18+ on hover, and to screen readers", async ({
  page,
}) => {
  const panel = await openPanel(page);
  const choices = panel.getByRole("group", { name: "18+" });

  await expect(choices).toHaveAccessibleDescription(ADULT_HINT);
  await expect(
    page.getByText(ADULT_HINT).filter({ visible: true }),
  ).toHaveCount(0);
  await panel.getByText("18+", { exact: true }).hover();

  await expect(
    page.getByText(ADULT_HINT).filter({ visible: true }),
  ).toBeVisible();
});

test("keeps the filters in use above the covers, to take off there", async ({
  page,
}) => {
  kept = {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, formats: ["manga"] },
  };
  const panel = await openPanel(page);
  const manga = panel.getByRole("button", { name: "Manga" });
  await expect(manga).toHaveAttribute("aria-pressed", "true");

  await filtersInUse(page).getByRole("button").first().click();

  await expect(filtersInUse(page)).toHaveCount(0);
  await expect(manga).toHaveAttribute("aria-pressed", "false");
});

test("goes to the panel from the filters that don't fit above the covers", async ({
  page,
}) => {
  kept = FILTERED;
  const panel = await openPanel(page);

  await filtersInUse(page).getByRole("button", { name: /more/iu }).click();

  await expect(
    panel.getByRole("heading", { name: "Sort and filter" }),
  ).toBeFocused();
});

test("keeps the fast-scroll handle beside the covers, off the panel", async ({
  page,
}) => {
  const panel = await openPanel(page);
  const handle = page.locator("[data-fast-scroll-handle]");

  await seriesList(page).hover();
  await page.mouse.wheel(0, 400);

  await expect(handle).toBeVisible();
  await expect
    .poll(async () => {
      const { x, width } = await boxOf(handle);
      return x + width;
    })
    .toBeLessThanOrEqual((await boxOf(panel)).x);
});

test("keeps the bar for picked series clear of the panel", async ({ page }) => {
  const panel = await openPanel(page);

  await seriesList(page)
    .getByRole("link")
    .first()
    .click({ modifiers: ["ControlOrMeta"] });

  const bar = page.getByRole("group", { name: "Selected series" });
  await expect(bar).toBeVisible();
  await settle(bar);
  const barBox = await boxOf(bar);
  expect(barBox.x + barBox.width).toBeLessThan((await boxOf(panel)).x);
  await expect(panel).toBeVisible();
});

for (const { width, height, scale } of [
  { width: 1280, height: 800, scale: LARGE },
  { width: 900, height: 700, scale: 1 },
  { width: 900, height: 700, scale: LARGE },
]) {
  test(`fits its rows at ${String(width)} by ${String(height)} and ${String(scale * 100)}% text`, async ({
    page,
  }) => {
    kept = FILTERED;
    await page.setViewportSize({ width, height });
    if (scale !== 1) {
      await setTextScale(page, scale);
    }

    const panel = await openPanel(page);

    expect(await sidewaysOverflow(page)).toEqual([]);
    expect(
      await panel.evaluate((element) =>
        [element, ...element.querySelectorAll("*")]
          .filter(
            (part) =>
              getComputedStyle(part).overflowY === "auto" &&
              part.scrollWidth > part.clientWidth,
          )
          .map((part) => part.getAttribute("class")),
      ),
    ).toEqual([]);
  });
}

test("has no accessibility violations with filters in use", async ({
  page,
}) => {
  kept = FILTERED;
  await openPanel(page);

  expect(await accessibilityViolations(page)).toEqual([]);
});
