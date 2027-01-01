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
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(12).map((series, index) => ({
  ...series,
  bookCount: 3,
  unreadCount: index % 2 === 0 ? 3 : 0,
}));
const ON_SHELF = 5;
const CATEGORIES = [
  { id: "shelf", name: "Shelf" },
  { id: "later", name: "Later" },
] as LibraryCategory[];
const ACTIONS = ["Categories", "Tags", "Mark as read", "Delete"];

let kept: LibraryListing = NEW_LIBRARY_LISTING;

function listed({ unread }: LibraryListing["filter"]) {
  return LIBRARY.filter(({ unreadCount }) =>
    unread === "only"
      ? unreadCount > 0
      : unread === "hide"
        ? unreadCount === 0
        : true,
  );
}

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryListing: () => kept,
  libraryCategories: () => CATEGORIES,
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
  librarySeries: (after, asked) =>
    pagedSeries(() => listed(asked.filter))(after, asked),
  librarySeriesCount: (filter) => listed(filter).length,
  categorySeries: (_, after, asked) =>
    pagedSeries(() => listed(asked.filter).slice(0, ON_SHELF))(after, asked),
  categorySeriesCount: (_, filter) => listed(filter).slice(0, ON_SHELF).length,
  librarySeriesIds: (_, filter) => listed(filter).map(({ id }) => id),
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

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

function bar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected series" });
}

async function openLibrary(page: Page, shown = LIBRARY.length): Promise<void> {
  await page.goto("/");
  await expect(covers(page)).toHaveCount(shown);
}

async function pick(page: Page, index: number): Promise<void> {
  await covers(page)
    .nth(index)
    .getByRole("link")
    .first()
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(bar(page)).toBeVisible();
  await settle(bar(page));
}

test("keeps the header, the category tabs and every cover where they are once picking starts", async ({
  page,
}) => {
  await openLibrary(page);
  const steady = [
    page.getByRole("heading", { level: 1, name: "Library" }),
    page.getByRole("button", { name: "Filter" }),
    page.getByRole("button", { name: "View options" }),
    page.getByRole("tab", { name: "Shelf" }),
    covers(page).nth(0),
    covers(page).nth(11),
  ];
  const before = await Promise.all(steady.map(boxOf));

  await pick(page, 1);

  expect(await Promise.all(steady.map(boxOf))).toEqual(before);
  await expect(page.getByText("1 selected")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Select all/ })).toHaveCount(
    1,
  );
});

test("keeps the picks through another category and a filter, and lets go of them with nothing listed", async ({
  page,
}) => {
  await openLibrary(page);
  await pick(page, 1);

  await page.getByRole("tab", { name: "Shelf" }).click();
  await expect(covers(page)).toHaveCount(ON_SHELF);
  await covers(page).nth(0).getByRole("checkbox").click();
  await expect(bar(page).getByText("2 selected")).toBeVisible();

  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByRole("radio", { name: "In progress" }).click();
  await expect(bar(page).getByText("2 selected")).toBeVisible();

  await bar(page)
    .getByRole("button", { name: /^Cancel selecting/ })
    .click();
  await expect(bar(page)).toHaveCount(0);
});

test("keeps the filters in use above the covers while picking", async ({
  page,
}) => {
  kept = {
    ...NEW_LIBRARY_LISTING,
    filter: { ...NEW_LIBRARY_LISTING.filter, unread: "only" },
  };
  await openLibrary(page, LIBRARY.length / 2);
  const chips = page.getByRole("button", { name: "Clear all" });
  const before = await boxOf(chips);

  await pick(page, 1);

  expect(await boxOf(chips)).toEqual(before);
});

test("selects every series from the bar, and ends with Escape", async ({
  page,
}) => {
  await openLibrary(page);
  await pick(page, 1);

  await bar(page)
    .getByRole("button", { name: /^Select all/ })
    .click();
  await expect(
    bar(page).getByText(`${String(LIBRARY.length)} selected`),
  ).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveCount(0);
  await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
});

test("holds the bar's actions back once the last pick is taken off", async ({
  page,
}) => {
  await openLibrary(page);
  await pick(page, 1);
  await covers(page).nth(1).getByRole("checkbox").click();

  await expect(bar(page).getByText("0 selected")).toBeVisible();
  await expect(
    bar(page).getByRole("button", { name: "Mark as read" }),
  ).toBeDisabled();
  await bar(page)
    .getByRole("button", { name: /^Cancel selecting/ })
    .click();
  await expect(bar(page)).toHaveCount(0);
});

for (const { name, viewport, textScale } of [
  {
    name: "a small window",
    viewport: { width: 900, height: 700 },
    textScale: 1,
  },
  {
    name: "a narrow window",
    viewport: { width: 420, height: 700 },
    textScale: 1,
  },
  {
    name: "text at twice its size",
    viewport: { width: 1280, height: 800 },
    textScale: 2,
  },
]) {
  test.describe(`in ${name}`, () => {
    test.use({ viewport });

    test("keeps the whole bar in the window, every control named and in reach", async ({
      page,
    }) => {
      await setTextScale(page, textScale);
      await page.goto("/");
      await pick(page, 0);

      const holder = await boxOf(bar(page));
      expect(holder.x).toBeGreaterThanOrEqual(0);
      expect(holder.x + holder.width).toBeLessThanOrEqual(viewport.width);
      for (const control of [/^Select all/, ...ACTIONS, /^Cancel selecting/]) {
        const button = bar(page).getByRole("button", { name: control });
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await boxOf(button);
        expect(box.x).toBeGreaterThanOrEqual(holder.x);
        expect(box.x + box.width).toBeLessThanOrEqual(holder.x + holder.width);
        expect(box.y + box.height).toBeLessThanOrEqual(
          holder.y + holder.height,
        );
      }
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}
