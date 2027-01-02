import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { type ShelvedBook, SectionShelf } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE as SHELF_TITLE } from "./series-shelf.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const SERIES = sampleSeriesId(21);
const SERIES_TITLE = "Sample Series 21";
const SERIES_PAGE = `/series/${SERIES}`;
const VOLUME_PAGE = `${SERIES_PAGE}/volume/2`;
const WIDE_WINDOW = { width: 1280, height: 800 };
const NARROW_WINDOW = { width: 760, height: 800 };
/** The row of column names over a table's own rows. */
const HEADER_ROWS = 1;

function about(page: Page): Locator {
  return page.getByRole("region", { name: "About this volume" });
}

function continueCard(page: Page): Locator {
  return page.getByRole("region", { name: "Continue", exact: true });
}

function volumeTiles(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("link");
}

function chapterRow(page: Page, title: string): Locator {
  return page.getByRole("row").filter({ hasText: title });
}

async function expectSeriesPage(page: Page): Promise<void> {
  await expect(page).toHaveURL(SERIES_PAGE);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

async function openVolumeFromSeries(page: Page): Promise<void> {
  await page.goto(SERIES_PAGE);
  await volumeTiles(page).filter({ hasText: "Volume 2" }).click();
  await expect(page).toHaveURL(VOLUME_PAGE);
  await expect(
    page.getByRole("heading", { level: 1, name: "Volume 2" }),
  ).toBeVisible();
}

test.use({
  platform: "linux",
  viewport: WIDE_WINDOW,
  backend: sampleLibraryOn("linux"),
});

test.beforeEach(async ({ page }) => {
  await serveSampleArt(page);
});

test.describe("a series with volumes made of chapters on Linux", () => {
  test("shows each volume as one cover saying how much of it is read", async ({
    page,
  }) => {
    await page.goto(SERIES_PAGE);

    await expect(volumeTiles(page)).toHaveText([
      /^\s*Volume 1\s*Read\s*$/,
      /^\s*Volume 2\s*1 of 4 chapters read\s*$/,
    ]);
    await expect(
      volumeTiles(page).nth(1).locator("[role=progressbar]"),
    ).toHaveAttribute("aria-valuemax", "4");
    expect(await textClippedUnmarked(page)).toEqual([]);
    const words = volumeTiles(page).nth(1).getByText("1 of 4 chapters read");
    expect(
      await words.evaluate((shown) => shown.scrollWidth <= shown.clientWidth),
    ).toBe(true);
  });

  test("counts volumes, not files, wherever it says how many there are", async ({
    page,
  }) => {
    await page.goto(SERIES_PAGE);

    await expect(
      page
        .getByRole("region", { name: "About this series" })
        .getByText("Manga · 2 volumes · 2 chapters", { exact: true }),
    ).toBeVisible();
    await expect(
      continueCard(page).getByText("1 of 2 volumes read", { exact: true }),
    ).toBeVisible();
    await expect(continueCard(page).getByRole("progressbar")).toHaveAttribute(
      "aria-valuemax",
      "2",
    );
    await expect(page.getByRole("tab")).toHaveText([
      /^\s*Volumes 2\s*$/,
      /^\s*Chapters 2\s*$/,
    ]);
    await page.getByRole("tab", { name: /Chapters/ }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "2 chapters", exact: true }),
    ).toBeAttached();
  });

  test("counts files everywhere in a narrow window, where it lists them", async ({
    page,
  }) => {
    await page.setViewportSize(NARROW_WINDOW);
    await page.goto(SERIES_PAGE);

    await expect(
      page.getByText("Manga · 10 books", { exact: true }),
    ).toBeVisible();
    await expect(
      continueCard(page).getByText("5 of 10 read", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "10 books", exact: true }),
    ).toBeVisible();
  });

  test("finds a volume by its name", async ({ page }) => {
    await page.goto(SERIES_PAGE);

    await page.getByRole("button", { name: "Find a book" }).click();
    await page.getByRole("searchbox", { name: "Find a book" }).fill("Volume 2");

    await expect(volumeTiles(page)).toHaveText([/Volume 2/]);
  });

  test("puts the newest volume first when sorted so", async ({ page }) => {
    await page.goto(SERIES_PAGE);

    await page.getByRole("button", { name: "Sort: In order" }).click();
    await page.getByRole("menuitemradio", { name: "Newest first" }).click();

    await expect(volumeTiles(page)).toHaveText([/Volume 2/, /Volume 1/]);
  });

  test.describe("on its own copy of the library", () => {
    test.use({ backend: sampleLibraryOn("linux") });

    test("picks every chapter in a volume with its cover, and marks them all", async ({
      page,
    }) => {
      await page.goto(SERIES_PAGE);
      await volumeTiles(page)
        .filter({ hasText: "Volume 2" })
        .click({ modifiers: ["ControlOrMeta"] });

      await page
        .getByRole("button", { name: "Mark read", exact: true })
        .last()
        .click();

      await expect(volumeTiles(page)).toHaveText([
        /^\s*Volume 1\s*Read\s*$/,
        /^\s*Volume 2\s*Read\s*$/,
      ]);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(volumeTiles(page).nth(1)).toContainText(
        "1 of 4 chapters read",
      );
    });
  });
});

test.describe("a series of nothing but volumes made of chapters on Linux", () => {
  function filed(volume: number, ...numbers: readonly number[]): ShelvedBook[] {
    return numbers.map((first) => ({
      kind: "chapter",
      numbers: { first, last: first },
      volume,
    }));
  }
  const shelf = new SectionShelf([...filed(1, 1, 2, 3), ...filed(2, 4, 5)]);

  test.use({
    backend: {
      ...shelf.backend(),
      seriesChapterVolumes: () => [
        { volume: 1, bookCount: 3, readCount: 0, startedCount: 0 },
        { volume: 2, bookCount: 2, readCount: 0, startedCount: 0 },
      ],
    },
  });

  test("shows their covers under one row with the count, finding and sorting", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: SHELF_TITLE }),
    ).toBeVisible();

    await expect(volumeTiles(page)).toHaveText([/Volume 1/, /Volume 2/]);
    await expect(
      page.getByText("2 volumes · 0 read", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("tab")).toHaveCount(0);
    await page.getByRole("button", { name: "Find a book" }).click();
    await page.getByRole("searchbox", { name: "Find a book" }).fill("Volume 2");
    await expect(volumeTiles(page)).toHaveText([/Volume 2/]);
  });
});

test.describe("a volume's page on Linux", () => {
  test("names the volume, its series, its counts and its folder", async ({
    page,
  }) => {
    await page.goto(VOLUME_PAGE);

    await expect(
      about(page).getByRole("heading", { level: 1, name: "Volume 2" }),
    ).toBeVisible();
    await expect(
      about(page).getByText(`In ${SERIES_TITLE}`, { exact: true }),
    ).toBeVisible();
    await expect(
      about(page).getByRole("link", { name: SERIES_TITLE, exact: true }),
    ).toHaveAttribute("href", SERIES_PAGE);
    await expect(
      about(page).getByText("Volume · 4 chapters · 112 pages"),
    ).toBeVisible();
    await expect(about(page)).toContainText(
      `Sample Comics › ${SERIES_TITLE} › Volume 02`,
    );
    const names = about(page).getByText(`Sample Comics › ${SERIES_TITLE}`);
    expect(
      await names
        .last()
        .evaluate((shown) => shown.scrollWidth <= shown.clientWidth),
    ).toBe(true);
    const buttons = await Promise.all(
      ["Mark read", "Show in folder"].map((name) =>
        boxOf(about(page).getByRole("button", { name })),
      ),
    );
    expect(buttons.map(({ height }) => height)).toEqual([36, 36]);
    expect(buttons[0]?.y).toBe(buttons[1]?.y);
  });

  test("puts Continue and the chapters beside the volume", async ({ page }) => {
    await page.goto(VOLUME_PAGE);

    await expect(
      continueCard(page).getByText("1 of 4 chapters read", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("4 chapters · 1 read", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(4 + HEADER_ROWS);
    const side = await about(page).boundingBox();
    const card = await continueCard(page).boundingBox();
    expect(card?.y).toBe(side?.y);
    expect(card?.x).toBeGreaterThan((side?.x ?? 0) + (side?.width ?? 0));
  });

  test("goes back to the series or the library from the breadcrumb", async ({
    page,
  }) => {
    await page.goto(VOLUME_PAGE);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });

    await expect(crumbs.getByRole("listitem")).toContainText([
      "Library",
      SERIES_TITLE,
      "Volume 2",
    ]);
    await expect(crumbs.getByRole("link", { name: "Library" })).toHaveAttribute(
      "href",
      "/",
    );
    await crumbs.getByRole("link", { name: SERIES_TITLE }).click();

    await expectSeriesPage(page);
  });

  for (const keys of ["Escape", "Alt+ArrowLeft"]) {
    test(`goes back to the series with ${keys}`, async ({ page }) => {
      await openVolumeFromSeries(page);

      await page.keyboard.press(keys);

      await expectSeriesPage(page);
      await expect(volumeTiles(page)).toHaveCount(2);
    });
  }

  test("closes an open menu with Escape before it leaves", async ({ page }) => {
    await page.goto(VOLUME_PAGE);
    await page.getByRole("button", { name: "Sort: In order" }).click();
    await expect(page.getByRole("menu")).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(VOLUME_PAGE);
    await page.keyboard.press("Escape");
    await expectSeriesPage(page);
  });

  test("closes the search with Escape before it leaves", async ({ page }) => {
    await page.goto(VOLUME_PAGE);
    await page.getByRole("button", { name: "Find a chapter" }).click();
    const field = page.getByRole("searchbox", { name: "Find a chapter" });
    await expect(field).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(field).toHaveCount(0);
    await expect(page).toHaveURL(VOLUME_PAGE);
  });

  test("ends picking with Escape before it leaves", async ({ page }) => {
    await page.goto(VOLUME_PAGE);
    const box = chapterRow(page, "Chapter 7").getByRole("checkbox");
    await box.click();
    await expect(box).toBeChecked();

    await page.keyboard.press("Escape");

    await expect(box).not.toBeChecked();
    await expect(page).toHaveURL(VOLUME_PAGE);
  });

  test("finds a chapter in the volume", async ({ page }) => {
    await page.goto(VOLUME_PAGE);

    await page.getByRole("button", { name: "Find a chapter" }).click();
    await page
      .getByRole("searchbox", { name: "Find a chapter" })
      .fill("Chapter 7");

    await expect(page.getByRole("row")).toHaveCount(1 + HEADER_ROWS);
    await expect(chapterRow(page, "Chapter 7")).toBeVisible();
  });

  test.describe("on its own copy of the library", () => {
    test.use({ backend: sampleLibraryOn("linux") });

    test("marks the whole volume read, offers unread then, and Undo puts it back", async ({
      page,
    }) => {
      await page.goto(VOLUME_PAGE);

      await about(page).getByRole("button", { name: "Mark read" }).click();

      await expect(
        page.getByText("4 chapters · 4 read", { exact: true }),
      ).toBeVisible();
      await expect(
        about(page).getByRole("button", { name: "Mark unread" }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", {
          name: "You’ve read every chapter in this volume",
        }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(
        page.getByText("4 chapters · 1 read", { exact: true }),
      ).toBeVisible();
    });
  });

  let shownInFolder: string[] = [];
  const sample = sampleLibraryOn("linux");

  test.describe("with a file manager", () => {
    test.use({
      backend: {
        ...sample,
        showBookInFolder: (book) => {
          shownInFolder = [...shownInFolder, book];
          return null;
        },
      },
    });

    test.beforeEach(() => {
      shownInFolder = [];
    });

    test("shows the volume's folder", async ({ page }) => {
      await page.goto(VOLUME_PAGE);

      await about(page).getByRole("button", { name: "Show in folder" }).click();

      await expect.poll(() => shownInFolder).toHaveLength(1);
    });

    test("holds both actions in the top bar's menu in a narrow window", async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_WINDOW);
      await page.goto(VOLUME_PAGE);
      await expect(
        about(page).getByRole("button", { name: "Mark read" }),
      ).toHaveCount(0);

      await page
        .getByRole("button", { name: "More for Volume 2", exact: true })
        .click();
      await expect(page.getByRole("menuitem")).toHaveText([
        /Mark every chapter read/,
        /Mark every chapter unread/,
        /Show in folder/,
      ]);
      await page.getByRole("menuitem", { name: "Show in folder" }).click();

      await expect.poll(() => shownInFolder).toHaveLength(1);
    });
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(VOLUME_PAGE);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test("fits the largest text without spilling or cutting words off", async ({
    page,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto(VOLUME_PAGE);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    expect(await sidewaysOverflow(page, "body")).toEqual([]);
    expect(await textClippedUnmarked(page)).toEqual([]);
  });
});
