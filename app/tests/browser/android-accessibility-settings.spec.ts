import type { Page } from "@playwright/test";

import type { SystemContrast } from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { expect, onPlatform, test } from "./fixtures.ts";
import { ANDROID_SCREENS } from "./android-screens.ts";

const SOLID_BARS = "Solid bars instead of see-through";
const SOLID_BARS_HELP = "Reader controls get a solid background.";

let contrasts: FakeChannel<SystemContrast> | undefined;

test.use({
  backend: {
    ...onPlatform("android").backend,
    watchSystemContrast: (channel) => {
      contrasts = channel;
      return null;
    },
  },
});

test.beforeEach(() => {
  contrasts = undefined;
});

async function reportContrast(contrast: SystemContrast): Promise<void> {
  await expect.poll(() => contrasts).toBeDefined();
  await contrasts?.send(contrast);
}

async function openAccessibility(page: Page): Promise<void> {
  await page.goto("/settings");
  await page.getByRole("link", { name: /^Accessibility/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Accessibility" }),
  ).toBeVisible();
}

function contrastOf(page: Page): Promise<string | null> {
  return page.evaluate(() =>
    document.documentElement.getAttribute("data-contrast"),
  );
}

for (const { name, viewport } of ANDROID_SCREENS) {
  test.describe(
    `Settings › Accessibility on an Android ${name}`,
    { tag: "@native" },
    () => {
      if (viewport !== undefined) {
        test.use({ viewport });
      }
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's settings");
      });

      test("lists Reduce motion and Higher contrast under Motion and contrast", async ({
        page,
      }) => {
        await openAccessibility(page);
        const section = page.getByRole("region", {
          name: "Motion and contrast",
        });

        await expect(
          section.getByRole("switch", { name: "Reduce motion" }),
        ).toBeVisible();
        await expect(
          section.getByRole("switch", { name: "Higher contrast" }),
        ).toBeVisible();
      });

      if (name === "phone") {
        test("lists Solid bars, off, between Reduce motion and Higher contrast", async ({
          page,
        }) => {
          await openAccessibility(page);
          const section = page.getByRole("region", {
            name: "Motion and contrast",
          });

          const switches = section.getByRole("switch");
          await expect(switches).toHaveCount(3);
          await expect(switches.nth(0)).toHaveAccessibleName("Reduce motion");
          await expect(switches.nth(1)).toHaveAccessibleName(SOLID_BARS);
          await expect(switches.nth(2)).toHaveAccessibleName("Higher contrast");
          await expect(
            section.getByRole("switch", { name: SOLID_BARS }),
          ).not.toBeChecked();
          await expect(section).toContainText(SOLID_BARS_HELP);
        });

        test("keeps Solid bars on after the app opens again", async ({
          page,
        }) => {
          await openAccessibility(page);
          await page.getByRole("switch", { name: SOLID_BARS }).click();

          await page.reload();

          await expect(
            page.getByRole("switch", { name: SOLID_BARS }),
          ).toBeChecked();
        });

        for (const contrast of ["medium", "high"] as const) {
          test(`holds Solid bars on while the phone's contrast is ${contrast}`, async ({
            page,
          }) => {
            await openAccessibility(page);
            const solid = page.getByRole("switch", { name: SOLID_BARS });

            await reportContrast(contrast);

            await expect(solid).toBeChecked();
            await expect(solid).toBeDisabled();
          });
        }

        test("hands Solid bars back once the phone's contrast is standard again", async ({
          page,
        }) => {
          await openAccessibility(page);
          await reportContrast("high");
          const solid = page.getByRole("switch", { name: SOLID_BARS });
          await expect(solid).toBeDisabled();

          await reportContrast("standard");

          await expect(solid).toBeEnabled();
          await expect(solid).not.toBeChecked();
        });
      } else {
        test("leaves Solid bars out, as a tablet's reader bars float", async ({
          page,
        }) => {
          await openAccessibility(page);

          await expect(
            page.getByRole("switch", { name: "Reduce motion" }),
          ).toBeVisible();
          await expect(
            page.getByRole("switch", { name: SOLID_BARS }),
          ).toHaveCount(0);
        });
      }

      test("holds every animation still with Reduce motion on", async ({
        page,
      }) => {
        await openAccessibility(page);

        await page.getByRole("switch", { name: "Reduce motion" }).click();
        await page.goto("/settings/advanced");

        await expect(
          page.getByRole("link", { name: /^Animations/ }),
        ).toContainText("All off");
      });

      test("starts Higher contrast from the phone's Contrast setting", async ({
        page,
      }) => {
        await openAccessibility(page);
        const higher = page.getByRole("switch", { name: "Higher contrast" });
        await expect(higher).not.toBeChecked();

        await reportContrast("medium");

        await expect(higher).toBeChecked();
      });

      test("draws the high contrast colours once Higher contrast is turned on, and the standard ones once it is off", async ({
        page,
      }) => {
        await openAccessibility(page);
        await reportContrast("standard");
        const higher = page.getByRole("switch", { name: "Higher contrast" });

        await higher.click();
        await expect(higher).toBeChecked();
        expect(await contrastOf(page)).toBe("high");
        await higher.click();

        await expect(higher).not.toBeChecked();
        expect(await contrastOf(page)).toBeNull();
      });

      test("follows the phone's contrast again once Higher contrast is set back to match it", async ({
        page,
      }) => {
        await openAccessibility(page);
        await reportContrast("medium");
        const higher = page.getByRole("switch", { name: "Higher contrast" });
        await higher.click();
        await expect(higher).not.toBeChecked();
        expect(await contrastOf(page)).toBeNull();

        await higher.click();

        await expect(higher).toBeChecked();
        expect(await contrastOf(page)).toBe("medium");
      });

      test("keeps the choice made here over the phone's setting", async ({
        page,
      }) => {
        await openAccessibility(page);
        await page.getByRole("switch", { name: "Higher contrast" }).click();

        await reportContrast("standard");

        expect(await contrastOf(page)).toBe("high");
      });
    },
  );
}
