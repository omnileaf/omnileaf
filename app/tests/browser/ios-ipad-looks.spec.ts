import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

testOnlyInItsWebview("ios");

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

test.describe("a series page on an iPad", () => {
  test.use({
    backend: {
      ...new FakeShelf([{ state: "read" }]).backend(),
      ...onPlatform("ios").backend,
    },
  });

  test("runs its grey ground to the bottom of the window", async ({ page }) => {
    await page.goto(`/series/${SERIES_ID}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const ground = page.locator('main [data-ground="grouped"]');
    await page.getByRole("main").evaluate((main) => {
      main.scrollTo(0, main.scrollHeight);
    });

    await expect(ground).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect
      .poll(async () => {
        const { y, height } = await boxOf(ground);
        return Math.round(y + height);
      })
      .toBeGreaterThanOrEqual(viewportOf(page).height);
  });
});
