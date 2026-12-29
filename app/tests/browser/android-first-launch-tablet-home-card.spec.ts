import { boxOf, expect, MEDIUM_MIN_WIDTH, test } from "./fixtures.ts";
import {
  APP_STORAGE_HOME,
  goToTheHomeStep,
  picker,
  pickingAHome,
} from "./home-picker.ts";

const SCREENS = [
  { device: "phone", viewport: { width: 390, height: 844 } },
  {
    device: "tablet",
    viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 },
  },
] as const;

test.use({ backend: pickingAHome() });

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "Android's folder picker");
  picker.reset();
  picker.isFirstLaunch = true;
});

for (const { device, viewport } of SCREENS) {
  test.describe(
    `the Home folder card on the first launch of an Android ${device}`,
    { tag: "@native" },
    () => {
      test.use({ viewport });

      test("shows the path under the title with no chip", async ({ page }) => {
        await goToTheHomeStep(page);

        const path = page.locator("code", {
          hasText: APP_STORAGE_HOME.location,
        });
        const title = await boxOf(
          page
            .getByRole("region", { name: "Home folder" })
            .getByRole("heading", { name: "Home folder" }),
        );
        await expect(path).toHaveCSS("border-top-width", "0px");
        expect((await boxOf(path)).x).toBe(title.x);
        expect((await boxOf(path)).y).toBeGreaterThanOrEqual(
          title.y + title.height,
        );
      });
    },
  );
}
