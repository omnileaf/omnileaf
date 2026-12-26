import type { Locator, Page } from "@playwright/test";

import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test, tokenColour } from "./fixtures.ts";
import {
  pagedSeries,
  sampleSeries,
  type WireSeries,
} from "./series-catalog.ts";

const LIBRARY = sampleSeries(40);
const FOUND_BY_A_SCAN = sampleSeries(160);
const FOCUSED = 122;
const SEARCH_FIELD = "Search your library";

let listed: readonly WireSeries[] = LIBRARY;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => listed),
    librarySeriesCount: () => listed.length,
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  listed = LIBRARY;
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

function coverOf(page: Page, index: number): Locator {
  return seriesList(page).getByRole("link", {
    name: new RegExp(LIBRARY[index]?.title ?? ""),
  });
}

async function columnsOf(page: Page): Promise<number> {
  return seriesList(page).evaluate(
    (list) =>
      getComputedStyle(list)
        .gridTemplateColumns.split(" ")
        .filter((track) => track !== "").length,
  );
}

async function focusFirst(page: Page): Promise<void> {
  await page.goto("/");
  await expect(coverOf(page, 0)).toBeVisible();
  await coverOf(page, 0).focus();
}

test("moves between covers with the arrow keys", async ({ page }) => {
  await focusFirst(page);
  const columns = await columnsOf(page);

  await page.keyboard.press("ArrowRight");
  await expect(coverOf(page, 1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(coverOf(page, 1 + columns)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(coverOf(page, columns)).toBeFocused();
  await page.keyboard.press("ArrowUp");

  await expect(coverOf(page, 0)).toBeFocused();
});

test("rings the cover in focus in the accent colour, round the whole tile", async ({
  page,
}) => {
  await focusFirst(page);

  await page.keyboard.press("ArrowRight");

  const cover = coverOf(page, 1);
  await expect(cover).toHaveCSS("outline-style", "solid");
  await expect(cover).toHaveCSS(
    "outline-color",
    await tokenColour(page, "--color-accent"),
  );
  await expect(cover).not.toHaveCSS("border-radius", "0px");
});

test("jumps to the last cover listed with End, and back with Home", async ({
  page,
}) => {
  await focusFirst(page);

  await page.keyboard.press("End");
  await expect(coverOf(page, LIBRARY.length - 1)).toBeFocused();
  await page.keyboard.press("Home");

  await expect(coverOf(page, 0)).toBeFocused();
});

test("opens the series in focus with Enter", async ({ page }) => {
  await focusFirst(page);

  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(new RegExp(`/series/${LIBRARY[0]?.id ?? ""}$`));
});

function linkOf(page: Page, series: number): Locator {
  const id = FOUND_BY_A_SCAN[series]?.id ?? "";
  return page.locator(`main [data-series-id="${id}"] [data-pickable-link]`);
}

/** Focuses a cover near the start of the list, then has a scan change the list. */
async function changeAroundFocused(
  page: Page,
  changed: readonly WireSeries[],
): Promise<void> {
  listed = FOUND_BY_A_SCAN.slice(FOCUSED - 2);
  await page.goto("/");
  await expect(linkOf(page, FOCUSED)).toBeVisible();
  await linkOf(page, FOCUSED).focus();
  listed = changed;
  await emitFakeEvent(page, "library-changed");
}

test(
  "keeps the focus on a cover as a scan lists many series before it",
  { tag: "@native" },
  async ({ page }) => {
    await changeAroundFocused(page, FOUND_BY_A_SCAN.slice(FOCUSED - 40));

    await expect
      .poll(() =>
        page
          .locator("main li[aria-posinset]")
          .last()
          .getAttribute("aria-setsize"),
      )
      .toBe(String(FOUND_BY_A_SCAN.length - FOCUSED + 40));
    await expect(linkOf(page, FOCUSED)).toBeFocused();
    await expect(linkOf(page, FOCUSED)).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(
      new RegExp(`/series/${FOUND_BY_A_SCAN[FOCUSED]?.id ?? ""}$`),
    );
  },
);

test(
  "moves the focus to the next cover as a scan takes the focused one away",
  { tag: "@native" },
  async ({ page }) => {
    await changeAroundFocused(
      page,
      FOUND_BY_A_SCAN.slice(FOCUSED - 2).filter((_, at) => at !== 2),
    );

    await expect(linkOf(page, FOCUSED)).toHaveCount(0);
    await expect(linkOf(page, FOCUSED + 1)).toBeFocused();
  },
);

test("starts selecting with the cover in focus on Space", async ({ page }) => {
  await focusFirst(page);
  await page.keyboard.press("ArrowRight");

  await page.keyboard.press("Space");

  await expect(
    seriesList(page).getByRole("checkbox", { name: LIBRARY[1]?.title ?? "" }),
  ).toBeChecked();
});

test("opens search with Ctrl F, its field in focus", async ({ page }) => {
  await page.goto("/");
  await expect(coverOf(page, 0)).toBeVisible();

  await page.keyboard.press("Control+f");

  await expect(page).toHaveURL(/\/search$/);
  await expect(
    page.getByRole("combobox", { name: SEARCH_FIELD }),
  ).toBeFocused();
});

test("names Ctrl F in the library's search field", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await expect(
    page.locator("main header").getByText("Ctrl F", { exact: true }),
  ).toBeVisible();
});
