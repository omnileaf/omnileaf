import type { Locator } from "@playwright/test";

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
  viewportOf,
} from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(3);
const WORD_INSET = 14;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function wordWidthOf(button: Locator): Promise<number> {
  return button.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  });
}

function brokenWords(title: Locator): Promise<string[]> {
  return title.evaluate((heading) => {
    const text = [...heading.childNodes].find(
      (node) => node instanceof Text && node.data.trim() !== "",
    );
    if (!(text instanceof Text)) {
      throw new Error("the title has no words");
    }
    return [...text.data.matchAll(/\S+/g)].flatMap((word) => {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const lines = [...range.getClientRects()].map(({ top }) => top);
      return new Set(lines).size > 1 ? [word[0]] : [];
    });
  });
}

test("keeps the words of a sheet's title whole at the largest text on a narrow iPhone @native", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's sheet");
  await page.setViewportSize({ width: 320, height: 693 });
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
  await openSortAndFilter(page);
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await settle(sheet);

  const title = sheet.getByRole("heading", { name: "Sort and filter" });
  expect(await brokenWords(title)).toEqual([]);
  const words = await boxOf(title);
  const reset = await boxOf(sheet.getByRole("button", { name: "Reset" }));
  expect(words.x + words.width).toBeLessThanOrEqual(reset.x);
  expect(reset.x + reset.width).toBeLessThanOrEqual(320);
});

test("draws a sheet bar's word action as a capsule as wide as its word on an iPhone", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's sheet");
  await page.goto("/");
  await expect(
    page.getByText(LIBRARY[0]?.title ?? "", { exact: true }),
  ).toBeVisible();
  await openSortAndFilter(page);
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await settle(sheet);

  const reset = sheet.getByRole("button", { name: "Reset" });
  const capsule = await boxOf(reset);

  expect(capsule.width).toBeCloseTo(
    (await wordWidthOf(reset)) + 2 * WORD_INSET,
    0,
  );
});
