import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  EXPANDED_MIN_WIDTH,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn } from "./screens.ts";

const TAG_HEIGHT = 28;
const SMALLEST_COVER = 88;
const COVER_GAP = 16;

testOnlyInItsWebview("ios");
test.use({
  backend: sampleLibraryOn("ios"),
});
test.beforeEach(async ({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
  await page.goto(`/series/${sampleSeriesId(4)}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

function rows(page: Page): Locator {
  return page.getByRole("main").locator("dl > div");
}

test("sets a series' tags as grey capsules on an iPad", async ({ page }) => {
  const tag = page
    .getByRole("list", { name: "Tags" })
    .getByRole("link")
    .first()
    .locator("> *");

  expect((await boxOf(tag)).height).toBe(TAG_HEIGHT);
  await expect(tag).toHaveCSS("border-top-width", "0px");
  await expect(tag).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-button-secondary"),
  );
});

test("opens Details inside its own white plate, each name over its value, on an upright iPad", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= EXPANDED_MIN_WIDTH, "upright only");
  const row = page.getByRole("button", { name: "Details", exact: true });
  await row.click();
  await expect(rows(page).first()).toBeVisible();

  const plate = row.locator("xpath=ancestor::div[.//dl][1]");
  await expect(plate).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-group"),
  );
  const [term, value] = await Promise.all([
    boxOf(rows(page).first().locator("dt")),
    boxOf(rows(page).first().locator("dd")),
  ]);
  expect(value.y).toBeGreaterThanOrEqual(term.y + term.height);
});

test("sets each name over its value in Details beside the books", async ({
  page,
}) => {
  test.skip(viewportOf(page).width < EXPANDED_MIN_WIDTH, "on its side only");
  const [term, value] = await Promise.all([
    boxOf(rows(page).first().locator("dt")),
    boxOf(rows(page).first().locator("dd")),
  ]);

  expect(value.y).toBeGreaterThanOrEqual(term.y + term.height);
  expect(value.x).toBeCloseTo(term.x, 0);
});

test("fills the row under Also in your library with covers of one size", async ({
  page,
}) => {
  const list = page
    .getByRole("region", { name: "Also in your library" })
    .getByRole("list");
  const related = list.getByRole("listitem").first();
  await expect(related).toBeVisible();

  const row = (await boxOf(list)).width + COVER_GAP;
  const perRow = Math.floor(row / (SMALLEST_COVER + COVER_GAP));
  expect((await boxOf(related)).width).toBeCloseTo(row / perRow - COVER_GAP, 0);
});
