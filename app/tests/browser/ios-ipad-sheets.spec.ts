import type { Locator, Page } from "@playwright/test";

import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const DESIGNS = { content: "designs" } as const;
const SERIES_WITH_TAGS = 4;
const HELD = {
  upright: { width: 834, height: 1194 },
  "on its side": { width: 1180, height: 820 },
};

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

async function expectGrey(page: Page, sheet: Locator): Promise<void> {
  await expect(sheet).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-grouped-sheet"),
  );
}

async function expectPlate(sheet: Locator, plate: Locator): Promise<void> {
  const [ground, fill] = await Promise.all(
    [sheet, plate].map((one) =>
      one.evaluate((box) => getComputedStyle(box).backgroundColor),
    ),
  );
  expect(fill).not.toBe(ground);
  expect(fill).not.toBe("rgba(0, 0, 0, 0)");
  await expect(plate).toHaveCSS("border-top-width", "0px");
}

async function expectInsideTheWindow(
  page: Page,
  sheet: Locator,
): Promise<void> {
  const box = await boxOf(sheet);
  const { width, height } = viewportOf(page);
  expect(box.x).toBeGreaterThan(0);
  expect(box.y).toBeGreaterThan(0);
  expect(box.x + box.width).toBeLessThan(width);
  expect(box.y + box.height).toBeLessThan(height);
}

async function openLabels(page: Page): Promise<Locator> {
  await page.goto(`/series/${sampleSeriesId(SERIES_WITH_TAGS)}`);
  await page
    .locator("[data-opens=labels]")
    .filter({ visible: true })
    .first()
    .click();
  const sheet = page.getByRole("dialog", { name: "Categories and tags" });
  await expect(sheet.getByRole("checkbox").first()).toBeVisible();
  return sheet;
}

for (const [held, viewport] of Object.entries(HELD)) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`an iPad held ${held}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test.describe("with a folder gone", () => {
        test.use({
          backend: sampleLibraryOn("ios", { ...DESIGNS, missing: "folder" }),
        });

        test("sets what needs attention on a plate in a grey sheet", async ({
          page,
        }) => {
          await page.goto("/");
          await page.getByRole("button", { name: /^Needs attention/ }).click();
          const sheet = page.getByRole("dialog", { name: "Needs attention" });
          await expect(sheet).toBeVisible();

          await expectGrey(page, sheet);
          await expectPlate(sheet, sheet.getByRole("list"));
          await expectInsideTheWindow(page, sheet);
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      });

      test.describe("on a series", () => {
        test.use({ backend: sampleLibraryOn("ios", DESIGNS) });

        test("sets Categories and tags on plates, with Close and Done in its bar", async ({
          page,
        }) => {
          const sheet = await openLabels(page);

          await expectGrey(page, sheet);
          for (const name of ["Categories", "Tags"]) {
            await expectPlate(
              sheet,
              sheet
                .getByRole("heading", { name, exact: true })
                .locator("xpath=following-sibling::div[1]"),
            );
          }
          const [close, done] = await Promise.all([
            boxOf(sheet.getByRole("button", { name: "Close" })),
            boxOf(sheet.getByRole("button", { name: "Done" })),
          ]);
          expect(close.y + close.height / 2).toBeCloseTo(
            done.y + done.height / 2,
            0,
          );
          await expectInsideTheWindow(page, sheet);
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      });
    });
  }
}

test.describe("with text at twice its size", () => {
  test.use({ backend: sampleLibraryOn("ios", DESIGNS) });

  test("keeps every category and tag of an iPad's sheet in reach", async ({
    page,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const sheet = await openLabels(page);
    const last = sheet.getByRole("group", { name: "Suggested" });
    await last.evaluate((tags) => {
      tags.scrollIntoView({ block: "end" });
    });
    const [tags, box] = await Promise.all([boxOf(last), boxOf(sheet)]);

    expect(tags.y).toBeGreaterThan(box.y);
    expect(tags.y + tags.height).toBeLessThanOrEqual(box.y + box.height);
    await expect(sheet.getByRole("button", { name: "Done" })).toBeInViewport({
      ratio: 1,
    });
    await expectInsideTheWindow(page, sheet);
  });
});
