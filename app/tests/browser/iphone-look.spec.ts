import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const PAGE_INSET = 16;
const TITLE_UNDER_BUTTONS = 10;
const COUNT_UNDER_TITLE = 8;
const READ = { state: "read" } as const;
const STARTED = { state: "started", page: 14 } as const;
const NOT_STARTED = { state: "notStarted" } as const;
const OTHER_TITLE = "Sample Series 07";
const LIBRARY = sampleSeries(3).map((series, at) =>
  at === 1 ? { ...series, bookCount: 4, unreadCount: 2 } : series,
);
const SHELF = new FakeShelf(
  [READ, STARTED, NOT_STARTED],
  {
    summary: "A harbour town keeps its lighthouse lit. ".repeat(8),
    tags: ["Sea", "Letters"],
    related: [
      {
        id: "0190a3e4-0000-8000-8000-0000000000a7",
        localNumber: 7,
        title: OTHER_TITLE,
        cover: null,
        bookCount: 5,
        readCount: 3,
        reason: { kind: "sameWriter" },
        isAdult: false,
      },
    ],
  },
  192,
);
const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  ...SHELF.backend(),
  appInfo: () => fakeAppInfo("ios"),
  librarySeries: () => ({ series: LIBRARY, next: null }),
  librarySeriesCount: () => LIBRARY.length,
  libraryCategories: () => [{ id: "reading", name: "Reading" }],
  categorySeriesCount: () => 2,
  creatorSeries: () => [],
  seriesLabels: () => ({
    keepsLabels: true,
    categories: [],
    tags: [],
    suggestedTags: [],
  }),
};

testOnlyInItsWebview("ios");
test.use({ backend: BACKEND });

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's look");
});

function heading(page: Page): Locator {
  return page.getByRole("heading", { level: 1 });
}

function linesOf(words: Locator): Promise<number> {
  return words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map(({ top }) => top)).size;
  });
}

test("sets the names of a row of covers on one line, whichever series was started", async ({
  page,
}) => {
  await page.goto("/");
  const names = LIBRARY.map(({ title }) =>
    page.getByText(title, { exact: true }),
  );
  await expect(page.getByRole("progressbar")).toHaveCount(1);

  const tops = await Promise.all(
    names.map(async (name) => (await boxOf(name)).y),
  );

  expect(new Set(tops.map(Math.round)).size).toBe(1);
});

test("starts the Library's large title at the page's edge, in its own room", async ({
  page,
}) => {
  await page.goto("/");
  const buttons = await boxOf(
    page.locator("[data-title-bar]").getByRole("button", { name: "More" }),
  );
  const title = await boxOf(heading(page));
  const count = await boxOf(page.getByText("3 series", { exact: true }));

  expect(title.x).toBeCloseTo(PAGE_INSET, 0);
  expect(count.x).toBeCloseTo(PAGE_INSET, 0);
  expect(title.y - (buttons.y + buttons.height)).toBeCloseTo(
    TITLE_UNDER_BUTTONS,
    0,
  );
  expect(count.y - (title.y + title.height)).toBeCloseTo(COUNT_UNDER_TITLE, 0);
});

test("folds the title of Settings into its bar as the page scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 440 });
  await page.goto("/settings");
  const folded = page
    .locator("[data-title-bar]")
    .getByText("Settings", { exact: true });
  await expect(folded).toHaveCSS("opacity", "0");
  expect((await boxOf(heading(page))).x).toBeCloseTo(PAGE_INSET, 0);

  await expect(async () => {
    await page.getByRole("main").evaluate((main) => {
      main.scrollTo({ top: main.scrollHeight, behavior: "instant" });
    });
    await expect(folded).toHaveCSS("opacity", "1", { timeout: 500 });
  }).toPass();
});

test("keeps a setting's name and value on one line, or sets the value under the name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings/library/tabs");
  const opensOn = page.getByRole("link", { name: /^The library opens on/ });
  await expect(opensOn).toBeVisible();

  const [name, value] = await opensOn.evaluate((row) =>
    [...row.querySelectorAll("span > span")].map((part) => {
      const { left, right, top, bottom } = part.getBoundingClientRect();
      return { left, right, top, bottom };
    }),
  );
  if (name === undefined || value === undefined) {
    throw new Error("the row says no value");
  }

  expect(
    await linesOf(opensOn.getByText("The library opens on", { exact: true })),
  ).toBe(1);
  const isUnder = value.top >= name.bottom;
  expect(isUnder ? value.left : value.right).toBeGreaterThan(
    isUnder ? name.left - 1 : name.right,
  );

  await page.setViewportSize({ width: 320, height: 568 });
  await expect
    .poll(async () => linesOf(opensOn.getByText("The tab used last")))
    .toBe(1);
  await expect
    .poll(() =>
      opensOn.evaluate((row) => {
        const lefts = [...row.querySelectorAll("span > span")].map(
          (part) => part.getBoundingClientRect().left,
        );
        return new Set(lefts).size;
      }),
    )
    .toBe(1);
});

test("sets the name to change on its own grey plate, clear of the title", async ({
  page,
}) => {
  await page.goto("/settings/library/tabs");
  await page.getByRole("button", { name: "More for Reading" }).click();
  await settle(page.getByRole("menu"));
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename category" });
  const field = dialog.getByRole("textbox");

  await expect(field).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-button-secondary"),
  );
  const title = await boxOf(dialog.getByRole("heading"));
  expect((await boxOf(field)).y - (title.y + title.height)).toBeGreaterThan(
    PAGE_INSET,
  );
});

test("breaks no word on the buttons that rename a category, however long the language makes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await page.addInitScript(() => {
    window.localStorage.setItem("omnileaf.language", "en-XA");
  });
  await page.goto("/settings/library/tabs");
  await page.getByRole("button", { name: /Ṁöŕé .*Reading/u }).click();
  await settle(page.getByRole("menu"));
  await page.getByRole("menuitem", { name: /Ŕéñáɱé/u }).click();
  const actions = page.getByRole("dialog").getByRole("button");

  await expect(actions).toHaveText([/Çáñçéļ/u, /Ŕéñáɱé/u]);
  for (const action of await actions.all()) {
    expect(await linesOf(action)).toBe(1);
  }
});

test("draws the way back to the library with the tab bar's own glyph", async ({
  page,
}) => {
  await page.goto("/creator/Nobody");
  await expect(heading(page)).toBeVisible();

  await expect(
    page.getByRole("main").locator('[data-icon="library"]'),
  ).toHaveCount(1);
});

test("sets the names of the other series as small as the Library's", async ({
  page,
}) => {
  await page.goto(`/series/${SERIES_ID}`);
  const section = page.getByRole("region", { name: "Also in your library" });
  const name = section.getByText(OTHER_TITLE, { exact: true });

  await expect(name).toHaveCSS("font-size", "13px");
  await expect(name).toHaveCSS("font-weight", "590");
  await expect(section.getByRole("heading")).toHaveCSS(
    "padding-inline-start",
    "16px",
  );
});

test("draws Continue's thin line and the accent's sign for Details", async ({
  page,
}) => {
  await page.goto(`/series/${SERIES_ID}`);
  const card = page.locator("[data-slot=card]").filter({
    has: page.getByRole("link", { name: /^Continue/ }),
  });

  expect((await boxOf(card.getByRole("progressbar"))).height).toBe(4);
  await expect(
    page.getByRole("button", { name: "Details" }).locator('[data-icon="info"]'),
  ).toHaveCSS("color", await tokenColour(page, "--color-accent"));
});

test("sets the app's icon and name in About as large as the first page does", async ({
  page,
}) => {
  await page.goto("/settings/about");
  const name = page.getByRole("heading", { level: 2, name: "Omnileaf" });

  const icon = await name.evaluate(
    (element) =>
      element.parentElement?.firstElementChild?.getBoundingClientRect().width,
  );

  expect(icon).toBe(100);
});
