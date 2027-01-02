import type { Locator, Page } from "@playwright/test";

import {
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const CREATOR = "/creator/Author%20A";
const ROUNDING_PX = 1;
const LARGEST_APP_TEXT_SCALE = 1.3;

test.use({ backend: sampleLibraryOn("ios", { content: "designs" }) });

async function openCreator(page: Page, textScale: number): Promise<Locator> {
  await setTextScale(page, textScale);
  await page.goto(CREATOR);
  const list = page.getByRole("list", { name: /Author A/ });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  return list;
}

async function columnsOf(list: Locator): Promise<number> {
  const lefts = await list
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => Math.round(item.getBoundingClientRect().left)),
    );
  return new Set(lefts).size;
}

test.describe("a creator's series on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(({ page, platform }) => {
    test.skip(
      platform !== "ios" || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "iPhones only",
    );
  });

  test("stand in three columns", async ({ page }) => {
    expect(await columnsOf(await openCreator(page, 1))).toBe(3);
  });

  for (const textScale of [LARGEST_APP_TEXT_SCALE, LARGEST_TEXT_SCALE]) {
    test(`take fewer, wider covers with text at ${String(textScale)} times its size, so each keeps its name`, async ({
      page,
    }) => {
      const list = await openCreator(page, textScale);

      await expect.poll(() => columnsOf(list)).toBeLessThan(3);
      const hiddenHeights = await list
        .getByText(/^Sample Series \d\d$/u)
        .evaluateAll((names) =>
          names.map((name) => name.scrollHeight - name.clientHeight),
        );
      expect(hiddenHeights).not.toEqual([]);
      expect(Math.max(...hiddenHeights)).toBeLessThanOrEqual(ROUNDING_PX);
    });
  }
});
