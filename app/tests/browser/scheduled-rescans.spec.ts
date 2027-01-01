import type { Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  onPlatform,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";

const SWITCH_NAME = "Check folders for new books";
const SWITCH_HELP = "While Omnileaf is open. Off saves battery.";
const TOUCH_TARGET = 44;
const PHONE_MAX_WIDTH = 599;

const IS_ON_BY_DEFAULT = {
  android: false,
  ios: false,
  linux: true,
  macos: true,
  windows: true,
} satisfies Record<Platform, boolean>;

function scheduledRescansSwitch(page: Page) {
  return page.getByRole("switch", { name: SWITCH_NAME });
}

function checksFromLibrarySettings(platform: Platform): boolean {
  return platform === "android" || platform === "linux";
}

for (const platform of ["ios", "android", "linux", "windows"] as const) {
  test.describe(`on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    const told: boolean[] = [];

    test.use({
      backend: {
        ...onPlatform(platform).backend,
        setScheduledRescans: (isOn) => {
          told.push(isOn);
        },
      },
    });

    test.beforeEach(() => {
      told.length = 0;
    });

    test("tells the library whether to check folders while the app is open", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect.poll(() => told.at(-1)).toBe(IS_ON_BY_DEFAULT[platform]);
    });

    test("offers the checks in Advanced with what they mean", async ({
      page,
    }) => {
      test.skip(
        checksFromLibrarySettings(platform),
        "Android and Linux check folders from Settings › Library",
      );
      await page.goto("/settings/advanced");

      const checks = scheduledRescansSwitch(page);

      await expect(checks).toHaveAttribute(
        "aria-checked",
        String(IS_ON_BY_DEFAULT[platform]),
      );
      await expect(checks).toHaveAccessibleDescription(SWITCH_HELP);
    });

    test("turns the checks over at once and keeps the choice", async ({
      page,
    }) => {
      test.skip(
        checksFromLibrarySettings(platform),
        "Android and Linux check folders from Settings › Library",
      );
      await page.goto("/settings/advanced");
      const wasOn = IS_ON_BY_DEFAULT[platform];

      await scheduledRescansSwitch(page).click();

      await expect(scheduledRescansSwitch(page)).toHaveAttribute(
        "aria-checked",
        String(!wasOn),
      );
      await expect.poll(() => told.at(-1)).toBe(!wasOn);
      await page.reload();
      await expect(scheduledRescansSwitch(page)).toHaveAttribute(
        "aria-checked",
        String(!wasOn),
      );
      await expect.poll(() => told.at(-1)).toBe(!wasOn);
    });

    test("spans the pane in a row tall enough to touch", async ({ page }) => {
      test.skip(
        checksFromLibrarySettings(platform),
        "Android and Linux check folders from Settings › Library",
      );
      await page.goto("/settings/advanced");
      const checks = scheduledRescansSwitch(page);
      const isIPhone =
        platform === "ios" && viewportOf(page).width <= PHONE_MAX_WIDTH;
      const rowOfSwitch = isIPhone ? checks.locator("..") : checks;

      const row = await boxOf(rowOfSwitch);
      const pane = await boxOf(rowOfSwitch.locator(".."));

      expect(row.x).toBeCloseTo(pane.x, 0);
      expect(row.width).toBeCloseTo(pane.width, 0);
      expect(row.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
    });

    test("offers the checks under the folders, and keeps the choice", async ({
      page,
    }) => {
      test.skip(platform !== "linux", "Linux chooses them from a list");
      await page.goto("/settings/library");
      const checks = page.getByRole("combobox", { name: "Rescan folders" });
      await expect(checks).toHaveValue("everyDay");

      await checks.selectOption("off");

      await expect.poll(() => told.at(-1)).toBe(false);
      await page.reload();
      await expect(checks).toHaveValue("off");
      await expect.poll(() => told.at(-1)).toBe(false);
    });
  });
}
