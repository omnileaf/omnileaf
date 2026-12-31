import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const DESIGNS = sampleLibraryOn("ios", { content: "designs" });
const UPRIGHT = { width: 834, height: 1194 };
const LARGE_UPRIGHT = { width: 1024, height: 1366 };
const ON_ITS_SIDE = { width: 1180, height: 820 };
const HALF_THE_SCREEN = { width: 640, height: 1194 };
const COVERS_UPRIGHT = 5;
const CREATOR = "/creator/Author%20A";

testOnlyInItsWebview("ios");
test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});
test.use({ backend: DESIGNS });

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

async function firstRowOf(items: Locator): Promise<number> {
  await expect(items.first()).toBeVisible();
  const tops = await items.evaluateAll((all) =>
    all.map((one) => Math.round(one.getBoundingClientRect().y)),
  );
  return tops.filter((top) => top === tops[0]).length;
}

async function coverWidth(cell: Locator): Promise<number> {
  return (await boxOf(cell.locator("img, [data-slot=cover]").first())).width;
}

for (const viewport of [UPRIGHT, LARGE_UPRIGHT]) {
  test.describe(`an iPad held upright, ${String(viewport.width)} wide`, () => {
    test.use({ viewport });

    test("draws five covers in a row of the Library", async ({ page }) => {
      await page.goto("/");

      expect(await firstRowOf(covers(page))).toBe(COVERS_UPRIGHT);
    });
  });
}

test.describe("a narrow window on an iPad", () => {
  test.use({ viewport: HALF_THE_SCREEN });

  test("draws fewer covers in a row rather than smaller ones", async ({
    page,
  }) => {
    await page.goto("/");

    expect(await firstRowOf(covers(page))).toBeLessThan(COVERS_UPRIGHT);
  });
});

for (const [held, viewport] of [
  ["upright", UPRIGHT],
  ["on its side", ON_ITS_SIDE],
] as const) {
  test.describe(`a creator's series on an iPad held ${held}`, () => {
    test.use({ viewport });

    test("have covers as wide as the Library's", async ({ page }) => {
      await page.goto("/");
      await expect(covers(page).first()).toBeVisible();
      const inLibrary = await coverWidth(covers(page).first());

      await page.goto(CREATOR);
      const cell = page
        .getByRole("list", { name: /Author A/ })
        .getByRole("listitem")
        .first();
      await expect(cell).toBeVisible();

      expect(await coverWidth(cell)).toBeCloseTo(inLibrary, 0);
    });
  });
}

test.describe("the Library as a list on an iPad", () => {
  test.use({
    backend: {
      ...DESIGNS,
      libraryView: async (...asked) => ({
        ...(await DESIGNS.libraryView(...asked)),
        display: "list",
      }),
    },
  });

  test("marks what is downloaded in the colours the covers use", async ({
    page,
  }) => {
    await page.goto("/");
    const mark = page.getByRole("img", { name: /ownloaded/ }).first();
    await expect(mark).toBeVisible();

    await expect(mark).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-cover-badge"),
    );
    await expect(mark).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-cover-badge"),
    );
  });
});
