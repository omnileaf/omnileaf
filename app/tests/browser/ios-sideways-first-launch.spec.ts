import type { Page, ViewportSize } from "@playwright/test";

import {
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  expectClearOfHomeBar,
  expectReachable,
  keepNotch,
  NOTCH,
  pressedUnderNotch,
  type SideInsets,
  SIDEWAYS_SIZES,
  UPRIGHT,
} from "./iphone-sideways.ts";
import { freshSampleLibraryOn } from "./screens.ts";

const HOME_BUTTON_PHONE_WIDTH = 667;
const STEPS = [
  { heading: "Welcome to Omnileaf", next: "Get started" },
  { heading: "Your backups and books are in Files", next: "Continue" },
  { heading: "Already have comics or books?", next: "Continue" },
  { heading: "A few choices", next: "Continue" },
];

const library = freshSampleLibraryOn("ios", { launch: "first" });

testOnlyInItsWebview("ios");
test.skip(({ hasTouch }) => !hasTouch, "an iPhone has a touch screen");
test.use({ backend: library.backend });
test.beforeEach(() => {
  library.startAfresh();
});

/** The smallest iPhone has a home button and square corners, so it keeps no room at its sides. */
function roomAtSides({ width }: ViewportSize): SideInsets {
  const room = width === HOME_BUTTON_PHONE_WIDTH ? 0 : NOTCH;
  return { left: room, right: room };
}

async function openFirstLaunch(page: Page): Promise<void> {
  await keepNotch(page, roomAtSides(viewportOf(page)));
  await page.goto("/first-launch");
  await expect(
    page.getByRole("heading", { name: "Welcome to Omnileaf" }),
  ).toBeVisible();
}

for (const viewport of SIDEWAYS_SIZES) {
  test.describe(
    `at ${String(viewport.width)} by ${String(viewport.height)}`,
    { tag: "@native" },
    () => {
      test.use({ viewport });

      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`takes each step in the phone's form at ${String(scale * 100)}% text`, async ({
          page,
        }) => {
          await setTextScale(page, scale);
          await openFirstLaunch(page);

          for (const [index, { heading, next }] of STEPS.entries()) {
            await expect(
              page.getByRole("heading", { name: heading }),
            ).toBeVisible();
            await expect(
              page.getByRole("button", { name: "Back" }),
            ).toHaveCount(index === 0 ? 0 : 1);
            expect(await sidewaysOverflow(page)).toEqual([]);
            expect(
              await pressedUnderNotch(page, roomAtSides(viewport)),
            ).toEqual([]);

            const button = page.getByRole("button", { name: next });
            await expectReachable(button);
            await expectClearOfHomeBar(button);
            await button.click();
          }

          await expect(
            page.getByRole("button", { name: "Open my library" }),
          ).toBeAttached();
        });
      }

      test("stays at its step when the phone turns", async ({ page }) => {
        await openFirstLaunch(page);
        await page.getByRole("button", { name: "Get started" }).click();
        const heading = page.getByRole("heading", {
          name: "Your backups and books are in Files",
        });
        await expect(heading).toBeVisible();

        await page.setViewportSize(UPRIGHT);

        await expect(heading).toBeVisible();
        await expect(page.getByRole("button", { name: "Back" })).toHaveCount(1);
      });
    },
  );
}
