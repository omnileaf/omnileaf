import type { Locator, Page } from "@playwright/test";

import type { LibraryCategory } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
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
import { entry, THURSDAY_EVENING } from "./history-entries.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { textStart } from "./text-start.ts";

const IPAD: FakeBackend = { ...DEFAULT_BACKEND, ...onPlatform("ios").backend };
const LARGE_BUTTON = 50;
const NARROWEST_ROW = 44;
const ON_ITS_SIDE = { width: 1180, height: 820 };
const UPRIGHT = { width: 834, height: 1194 };
const HEADING_GAP = 48;
const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] as LibraryCategory[];

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

async function expectPlate(page: Page, plate: Locator): Promise<void> {
  await expect(plate).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-group"),
  );
  await expect(plate).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(plate).toHaveCSS(
    "border-top-left-radius",
    await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.borderRadius = "var(--native-radius-group)";
      document.body.append(probe);
      const { borderTopLeftRadius } = getComputedStyle(probe);
      probe.remove();
      return borderTopLeftRadius;
    }),
  );
}

test.describe("covers with a progress bar on an iPad", () => {
  const SERIES = sampleSeries(3).map((one, index) => ({
    ...one,
    bookCount: 4,
    unreadCount: index === 1 ? 2 : 4,
  }));
  test.use({
    backend: {
      ...IPAD,
      librarySeries: () => ({ series: SERIES, next: null }),
      librarySeriesCount: () => SERIES.length,
    },
  });

  test("keep every name of a row on one line", async ({ page }) => {
    await page.goto("/");
    const covers = page.locator("[data-series-id]");
    await expect(covers).toHaveCount(SERIES.length);
    await expect(covers.getByRole("progressbar")).toHaveCount(1);
    const tops = await Promise.all(
      SERIES.map(async ({ title }) => {
        const { y } = await boxOf(
          covers.locator("p").filter({ hasText: title }),
        );
        return y;
      }),
    );

    expect(new Set(tops).size).toBe(1);
  });
});

test.describe("a series' covers on an iPad", () => {
  test.use({ backend: sampleLibraryOn("ios", { content: "designs" }) });

  test("keep the started book's name on its neighbours' line", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(4)}`);
    const [started, unread] = [3, 4].map((volume) =>
      page
        .getByRole("main")
        .getByRole("listitem")
        .getByText(`Volume ${String(volume)}`, { exact: true })
        .filter({ visible: true })
        .first(),
    ) as [Locator, Locator];
    await expect(started).toBeVisible();

    expect((await boxOf(started)).y).toBeCloseTo((await boxOf(unread)).y, 0);
  });
});

test.describe("History on an iPad", () => {
  test.use({
    backend: {
      ...IPAD,
      readingHistory: () => ({
        entries: [
          entry(4, "2026-10-08T21:40:00.000Z", {
            state: "page",
            page: 14,
            pageCount: 192,
          }),
          entry(7, "2026-10-08T08:12:00.000Z", { state: "end" }),
        ],
        next: null,
      }),
    },
  });

  test("sets a day's books on a white plate over the grey ground", async ({
    page,
  }) => {
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    const list = page
      .getByRole("region", { name: "Today" })
      .getByRole("list")
      .first();

    await expect(page.locator('main [data-ground="grouped"]')).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect(list).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe("History with nothing in it on an iPad", () => {
  test.use({ backend: IPAD });

  test("offers the library as a filled capsule", async ({ page }) => {
    await page.goto("/history");
    const link = page
      .getByRole("main")
      .getByRole("link", { name: "Go to the library" });

    await expect(link).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-primary"),
    );
    expect((await boxOf(link)).height).toBe(LARGE_BUTTON);
  });
});

test.describe("the library's own pages in an iPad's Settings", () => {
  test.use({
    backend: {
      ...IPAD,
      libraryTags: () => [
        { name: "Slice of life", seriesCount: 12 },
        { name: "Seinen", seriesCount: 7 },
      ],
      libraryCategories: () => [...CATEGORIES],
      categorySeriesCount: () => 6,
      seriesLabels: () => ({
        keepsLabels: true,
        categories: [],
        tags: [],
        suggestedTags: [],
      }),
    },
  });

  test("sets the tags on one plate under a round search field", async ({
    page,
  }) => {
    await page.goto("/settings/library/tags");
    const tags = page.getByRole("list", { name: "Tags" });
    await expect(tags).toBeVisible();

    await expectPlate(page, tags);
    await expect(
      page.getByRole("main").getByRole("searchbox").locator("xpath=.."),
    ).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-secondary"),
    );
  });

  test("sets the tabs on one plate", async ({ page }) => {
    await page.goto("/settings/library/tabs");
    const list = page.getByRole("list", { name: "Library tabs" });
    await expect(list).toBeVisible();

    await expectPlate(page, list.locator("xpath=.."));
  });

  test("adds a folder from a row in the accent, with no box of its own", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    const add = page
      .getByRole("main")
      .getByRole("button", { name: "Add a folder" });

    await expect(add).toHaveCSS("border-top-width", "0px");
    await expect(add).toHaveCSS(
      "color",
      await tokenColour(page, "--color-accent"),
    );
    const [row, plate] = await Promise.all([
      boxOf(add),
      boxOf(add.locator("xpath=ancestor::*[@data-settings-group][1]")),
    ]);
    expect(row.width).toBeCloseTo(plate.width, 0);
    expect(row.height).toBeGreaterThanOrEqual(NARROWEST_ROW);
  });

  test("starts the home folder's caption with the headings under it", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    const main = page.getByRole("main");
    const caption = main.getByText("The library stays inside the app.");
    await expect(caption).toBeVisible();

    expect(await textStart(caption)).toBeCloseTo(
      await textStart(main.getByRole("heading", { name: "Folders" })),
      0,
    );
  });

  test("offers where the library opens as a row that says its value", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const row = page.getByRole("link", { name: /^The library opens on/ });
    await expect(row).toBeVisible();

    await expectPlate(page, row.locator("xpath=.."));
  });
});

test.describe("a folder that looks empty in an iPad's Settings", () => {
  test.use({ backend: sampleLibraryOn("ios", { folders: "trouble" }) });

  test("is warned of above the folders, with its actions as rows", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    const main = page.getByRole("main");
    const card = main.getByRole("status").filter({
      has: page.getByRole("heading", { name: "Sample Archive looks empty" }),
    });
    await expect(card).toBeVisible();

    const box = await boxOf(card);
    const folders = await boxOf(
      main.getByRole("heading", { name: "Folders", exact: true }),
    );
    expect(box.y + box.height).toBeLessThanOrEqual(folders.y);
    for (const action of ["Remove its books", "Rescan"]) {
      const row = await boxOf(card.getByRole("button", { name: action }));
      expect(row.width).toBeCloseTo(box.width, 0);
      expect(row.height).toBeGreaterThanOrEqual(NARROWEST_ROW);
    }
  });
});

test.describe("a volume's page on an iPad on its side", () => {
  test.use({
    backend: sampleLibraryOn("ios"),
    viewport: ON_ITS_SIDE,
  });

  test("heads the chapters with their count instead of an empty band", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(21)}/volume/1`);
    const heading = page.getByRole("heading", { name: /^\d+ chapters$/ });

    await expect(heading).toBeVisible();
    expect((await boxOf(heading)).height).toBeGreaterThan(1);
    const [name, find] = await Promise.all([
      boxOf(heading),
      boxOf(page.getByRole("searchbox", { name: "Find a book" })),
    ]);
    expect(find.y - (name.y + name.height)).toBeLessThan(HEADING_GAP);
  });

  test("lists the chapters in the rows an upright iPad has, with no table", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(21)}/volume/1`);
    const books = page.locator("[data-place-rows]");
    const rows = books.getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    await expect(books.getByRole("columnheader")).toHaveCount(0);
    await expect(books.getByRole("checkbox")).toHaveCount(0);
    const onItsSide = await rows.first().innerText();

    await page.setViewportSize(UPRIGHT);

    await expect.poll(async () => rows.first().innerText()).toBe(onItsSide);
  });
});
