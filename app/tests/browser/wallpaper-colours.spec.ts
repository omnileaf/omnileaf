import type { Page } from "@playwright/test";

import type { WallpaperColours } from "../../src/lib/ipc/bindings.ts";
import { BLUE_WALLPAPER as SAMPLE, uniformRoles } from "../sample-wallpaper.ts";
import {
  accessibilityViolations,
  appPageShown,
  expect,
  leaveAndComeBack,
  onPlatform,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

const COLOURS_KEY = "omnileaf.colours";
const LIGHT_PRIMARY = "--android-wallpaper-light-primary";

const BLUE: WallpaperColours = {
  light: uniformRoles(0x416189),
  dark: uniformRoles(0xb1c8ec),
};
const ROSE: WallpaperColours = {
  light: uniformRoles(0x8c4a5d),
  dark: uniformRoles(0xffb0c4),
};

let wallpaper: WallpaperColours = BLUE;
let wallpaperReads = 0;

testOnlyInItsWebview("android");

test.use({
  backend: {
    ...onPlatform("android").backend,
    wallpaperColours: () => {
      wallpaperReads += 1;
      return wallpaper;
    },
  },
});

test.beforeEach(() => {
  wallpaper = BLUE;
  wallpaperReads = 0;
});

/** Waits for the page too, as the app takes its first colours before it draws anything or follows the phone. */
async function settingsShownInBlue(page: Page): Promise<void> {
  await page.goto("/settings");
  await appPageShown(page);
  await expect.poll(() => lightPrimary(page)).toBe("#416189");
}

async function chooseColours(page: Page, choice: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [COLOURS_KEY, choice] as const,
  );
}

function lightPrimary(page: Page): Promise<string> {
  return page.evaluate(
    (name) =>
      getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
    LIGHT_PRIMARY,
  );
}

function tabPill(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--native-color-tab-pill)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
}

test.describe("colours from the wallpaper", () => {
  test("takes Android's wallpaper colours when they are the chosen colours", async ({
    page,
  }) => {
    await chooseColours(page, "wallpaper");

    await page.goto("/settings");

    await expect(page.locator(":root")).toHaveAttribute(
      "data-colours",
      "wallpaper",
    );
    await expect.poll(() => lightPrimary(page)).toBe("#416189");
  });

  test("keeps Omnileaf's colours until the wallpaper's are chosen", async ({
    page,
  }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await expect(page.locator(":root")).not.toHaveAttribute("data-colours");
  });

  test("follows a new wallpaper when the app comes back to the front", async ({
    page,
  }) => {
    await chooseColours(page, "wallpaper");
    await settingsShownInBlue(page);
    wallpaper = ROSE;

    await leaveAndComeBack(page);

    await expect.poll(() => lightPrimary(page)).toBe("#8c4a5d");
  });

  test("reads the wallpaper once when Android brings the app back with focus", async ({
    page,
  }) => {
    await chooseColours(page, "wallpaper");
    await settingsShownInBlue(page);
    const readsBefore = wallpaperReads;

    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await leaveAndComeBack(page);

    await expect.poll(() => wallpaperReads).toBe(readsBefore + 1);
  });

  test("draws the tab bar's pill in the wallpaper's colours", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await chooseColours(page, "wallpaper");

    await page.goto("/settings");

    await expect
      .poll(() => tabPill(page))
      .toBe(`rgb(${[0x41, 0x61, 0x89].join(", ")})`);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the wallpaper's colours in the ${colorScheme} theme`, async ({
      page,
    }) => {
      wallpaper = SAMPLE;
      await page.emulateMedia({ colorScheme });
      await chooseColours(page, "wallpaper");
      await page.goto("/settings");
      await expect(page.locator(":root")).toHaveAttribute(
        "data-colours",
        "wallpaper",
      );

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});
