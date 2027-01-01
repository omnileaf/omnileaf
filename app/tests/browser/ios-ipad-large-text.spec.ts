import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { isCut, overlappingLines } from "./text-lines.ts";

const WINDOWS = {
  "11 inch iPad on its side": { width: 1194, height: 834 },
  "13 inch iPad upright": { width: 1024, height: 1366 },
  "13 inch iPad on its side": { width: 1366, height: 1024 },
};
const UPRIGHT = { "11 inch iPad upright": { width: 834, height: 1194 } };
const LARGE_TEXT_SCALE = 1.5;
const CHAPTERS = `/series/${sampleSeriesId(20)}`;
const COVERS = {
  volumes: `/series/${sampleSeriesId(4)}`,
  "volumes and chapters": `/series/${sampleSeriesId(21)}`,
};

test.use({ backend: sampleLibraryOn("ios") });

testOnlyInItsWebview("ios");

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

function findABook(page: Page): Locator {
  return page.getByRole("searchbox", { name: "Find a book" });
}

/** How much wider an empty field is than the words drawn in it. */
function roomBesideWords(searchField: Locator): Promise<number> {
  return searchField.evaluate((field: HTMLInputElement) => {
    const words = document.createElement("span");
    words.textContent = field.placeholder;
    words.style.font = getComputedStyle(field).font;
    words.style.position = "fixed";
    words.style.whiteSpace = "nowrap";
    document.body.append(words);
    const { width } = words.getBoundingClientRect();
    words.remove();
    const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(field);
    return (
      field.clientWidth -
      Number.parseFloat(paddingInlineStart) -
      Number.parseFloat(paddingInlineEnd) -
      width
    );
  });
}

function textSize(words: Locator): Promise<number> {
  return words.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
}

for (const [device, viewport] of Object.entries(WINDOWS)) {
  for (const scale of [1, LARGE_TEXT_SCALE, LARGEST_TEXT_SCALE]) {
    test.describe(`a ${device} with text at ${String(scale)}`, () => {
      test.use({ viewport, screen: viewport });

      test("keeps a chapter's words apart and the words in Find a book whole", async ({
        page,
      }) => {
        await serveSampleArt(page);
        await setTextScale(page, scale);
        await page.goto(CHAPTERS);
        const row = page.getByRole("listitem").filter({
          has: page.getByRole("button", {
            name: "More for Chapter 1",
            exact: true,
          }),
        });
        const name = row.getByText("Chapter 1", { exact: true });
        await row.scrollIntoViewIfNeeded();

        expect(await overlappingLines(row)).toEqual([]);
        expect(await isCut(name)).toBe(false);
        expect(await roomBesideWords(findABook(page))).toBeGreaterThanOrEqual(
          0,
        );
      });
    });
  }
}

for (const [device, viewport] of Object.entries({ ...UPRIGHT, ...WINDOWS })) {
  test.describe(`a ${device} with the largest text`, () => {
    test.use({ viewport, screen: viewport });
    test.beforeEach(async ({ page }) => {
      await serveSampleArt(page);
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    for (const [kind, path] of Object.entries(COVERS)) {
      test(`keeps the words in Find a book whole over a series' ${kind}`, async ({
        page,
      }) => {
        await page.goto(path);
        await findABook(page).scrollIntoViewIfNeeded();

        expect(await roomBesideWords(findABook(page))).toBeGreaterThanOrEqual(
          0,
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      });
    }

    test("keeps the choices for crash reports in one row", async ({ page }) => {
      await page.goto("/settings/privacy");
      const choices = page
        .getByRole("radiogroup", { name: "Crash reports" })
        .getByRole("radio");
      await expect(choices).toHaveCount(3);

      const tops = await choices.evaluateAll((radios) =>
        radios.map((radio) => radio.getBoundingClientRect().top),
      );

      expect(new Set(tops).size).toBe(1);
    });
  });
}

for (const [device, viewport] of Object.entries(WINDOWS)) {
  test.describe(`${device} with the largest text`, () => {
    test.use({ viewport, screen: viewport });

    test("keeps the name over the list of settings whole", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/settings/general");
      const name = page
        .getByRole("main")
        .locator("p", { hasText: /^Settings$/u });
      await expect(name).toBeVisible();

      expect(await isCut(name)).toBe(false);
    });

    test("keeps Back clear of the tab bar on a page inside a section", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/settings/library/tabs");
      const [back, bar] = await Promise.all([
        boxOf(page.getByRole("link", { name: "Back to Library" })),
        boxOf(page.getByRole("navigation", { name: "Main" })),
      ]);

      expect(back.x + back.width <= bar.x || back.y >= bar.y + bar.height).toBe(
        true,
      );
    });
  });
}

test("sets the names of Library tabs in the type of the rows under them", async ({
  page,
}) => {
  await setTextScale(page, LARGEST_TEXT_SCALE);
  await page.goto("/settings/library/tabs");
  const opensOn = await textSize(
    page.getByText("The library opens on", { exact: true }),
  );

  for (const name of ["Reading", "New category"]) {
    expect(
      await textSize(
        page.getByRole("main").getByText(name, { exact: true }).first(),
      ),
      name,
    ).toBe(opensOn);
  }
});

test.describe("More under a series' summary on an upright iPad", () => {
  const viewport = UPRIGHT["11 inch iPad upright"];
  test.use({ viewport, screen: viewport });

  test("grows with the summary's words", async ({ page }) => {
    await serveSampleArt(page);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto(COVERS.volumes);
    const more = page.getByRole("button", { name: "More", exact: true });

    expect(await textSize(more)).toBe(
      await textSize(page.getByText(/^A lighthouse keeper/u).first()),
    );
  });
});
