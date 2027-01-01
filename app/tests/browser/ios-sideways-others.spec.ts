import type { Page } from "@playwright/test";

import {
  boxOf,
  expect,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const IPAD_SCREEN = { width: 820, height: 1180 };
const IPAD_WINDOWS = [
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 700, height: 1180 },
  { width: 700, height: 500 },
];
const PATHS = ["/", "/history", "/settings"];

async function openPage(page: Page, path: string): Promise<void> {
  await serveSampleArt(page);
  await page.goto(path);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

test.describe("an iPad", () => {
  testOnlyInItsWebview("ios");
  test.use({ backend: sampleLibraryOn("ios"), screen: IPAD_SCREEN });

  for (const viewport of IPAD_WINDOWS) {
    test.describe(`in a window of ${String(viewport.width)} by ${String(viewport.height)}`, () => {
      test.use({ viewport });

      for (const path of PATHS) {
        test(`keeps its tabs at the top on ${path}`, async ({ page }) => {
          await openPage(page, path);

          await expect(page.locator("[data-phone-form]")).toHaveCount(0);
          const bar = await boxOf(
            page.getByRole("navigation", { name: "Main" }),
          );
          expect(bar.y + bar.height).toBeLessThan(viewport.height / 2);
        });
      }
    });
  }
});

test.describe("an Android phone on its side", () => {
  testOnlyInItsWebview("android");
  test.use({
    backend: sampleLibraryOn("android"),
    viewport: { width: 844, height: 390 },
  });

  for (const path of PATHS) {
    test(`keeps its rail beside ${path}`, async ({ page }) => {
      await openPage(page, path);

      await expect(page.locator(":root[data-phone-form]")).toHaveCount(0);
      const inPhoneForm = page.getByRole("main").locator("[data-phone-form]");
      if (path === "/") {
        await expect(inPhoneForm.first()).toBeVisible();
      } else {
        await expect(inPhoneForm).toHaveCount(0);
      }
      const rail = await boxOf(page.getByRole("navigation", { name: "Main" }));
      const { width, height } = viewportOf(page);
      expect(rail.x + rail.width).toBeLessThan(width / 2);
      expect(rail.height).toBeGreaterThan(height / 2);
    });
  }
});

test.describe("an Android tablet", () => {
  testOnlyInItsWebview("android");
  test.use({ backend: sampleLibraryOn("android") });

  for (const { held, viewport, inPhoneForm } of [
    {
      held: "on its side",
      viewport: { width: 1280, height: 800 },
      inPhoneForm: [],
    },
    {
      held: "upright",
      viewport: { width: 800, height: 1280 },
      inPhoneForm: ["/", "/history"],
    },
  ]) {
    test.describe(held, () => {
      test.use({ viewport, screen: viewport });

      for (const path of PATHS) {
        const isHeld = inPhoneForm.includes(path);
        test(`${isHeld ? "takes" : "leaves"} the phone's form on ${path}`, async ({
          page,
        }) => {
          await openPage(page, path);

          await expect(page.locator(":root[data-phone-form]")).toHaveCount(
            isHeld ? 1 : 0,
          );
          const rail = await boxOf(
            page.getByRole("navigation", { name: "Main" }),
          );
          expect(rail.x + rail.width).toBeLessThan(viewport.width / 2);
          expect(rail.height).toBeGreaterThan(viewport.height / 2);
        });
      }
    });
  }
});
