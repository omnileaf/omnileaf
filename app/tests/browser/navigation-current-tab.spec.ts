import type { Page, TestInfo } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import {
  historyPlaceOf,
  libraryShown,
  mainOf,
  pathOf,
  placeAfterAPlainBack,
  scrollLibraryDown,
  SETTINGS_TOP,
  tabOf,
} from "./tap-open-tab.ts";

interface Look {
  readonly name: string;
  readonly platform: Platform;
  readonly project: string;
  readonly settingsOpensOn: string;
  /** Whether choosing the open section again opens it again, where Android goes to its top instead. */
  readonly opensAgain: boolean;
}

const LOOKS: readonly Look[] = [
  {
    name: "an Android tablet",
    platform: "android",
    project: "chromium-tablet",
    settingsOpensOn: SETTINGS_TOP,
    opensAgain: false,
  },
  {
    name: "an iPad",
    platform: "ios",
    project: "webkit-tablet",
    settingsOpensOn: SETTINGS_TOP,
    opensAgain: true,
  },
  {
    name: "Windows",
    platform: "windows",
    project: "chromium-desktop",
    settingsOpensOn: "/settings/general",
    opensAgain: true,
  },
  {
    name: "macOS",
    platform: "macos",
    project: "webkit-desktop",
    settingsOpensOn: "/settings/general",
    opensAgain: true,
  },
  {
    name: "Linux",
    platform: "linux",
    project: "webkit-desktop",
    settingsOpensOn: "/settings/general",
    opensAgain: true,
  },
];

async function openSeriesWithTheKeyboard(page: Page): Promise<void> {
  await mainOf(page)
    .locator("a[href^='/series/']:not([inert] a)")
    .first()
    .focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => pathOf(page)).toMatch(/^\/series\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** The tabs drawn chosen, heavier than the rest in every look, and the tabs marked as the current page. */
function tabsShown(
  page: Page,
): Promise<{ chosen: string[]; current: string[] }> {
  return page.getByRole("navigation", { name: "Main" }).evaluate((bar) => {
    const tabs = [...bar.querySelectorAll<HTMLElement>("a[data-tab]")];
    const typeOf = (tab: HTMLElement): string => {
      const { color, fontWeight } = getComputedStyle(tab);
      return `${fontWeight} ${color}`;
    };
    const types = tabs.map(typeOf);
    return {
      chosen: tabs
        .filter(
          (tab) => types.filter((type) => type === typeOf(tab)).length === 1,
        )
        .map((tab) => tab.dataset.tab ?? ""),
      current: tabs
        .filter((tab) => tab.getAttribute("aria-current") === "page")
        .map((tab) => tab.dataset.tab ?? ""),
    };
  });
}

function onlyWhereItIsDrawn(look: Look, testInfo: TestInfo): void {
  test.skip(
    testInfo.project.name !== look.project,
    `${look.name} is drawn in ${look.project}`,
  );
}

for (const look of LOOKS) {
  test.describe(`activating the current navigation item on ${look.name}`, () => {
    test.use({ backend: sampleLibraryOn(look.platform) });

    test("goes back to the Library from a series opened in it, as a plain back does", async ({
      page,
    }, testInfo) => {
      onlyWhereItIsDrawn(look, testInfo);
      await page.goto("/");
      await libraryShown(page);
      const atTheLibrary = await historyPlaceOf(page);
      await openSeriesWithTheKeyboard(page);
      const afterABack = placeAfterAPlainBack(
        await historyPlaceOf(page),
        atTheLibrary,
      );

      await tabOf(page, "Library").click();

      await expect.poll(() => pathOf(page)).toBe("/");
      await libraryShown(page);
      expect(await historyPlaceOf(page)).toEqual(afterABack);
    });

    test("goes to where Settings opens from Settings › Reader", async ({
      page,
    }, testInfo) => {
      onlyWhereItIsDrawn(look, testInfo);
      await page.goto("/settings/reading");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      await tabOf(page, "Settings").click();

      await expect.poll(() => pathOf(page)).toBe(look.settingsOpensOn);
    });

    test("chooses the page's own tab after passing back through history to the same section", async ({
      page,
    }, testInfo) => {
      onlyWhereItIsDrawn(look, testInfo);
      test.skip(
        look.platform === "ios",
        "an iPad draws its sections in a top tab bar",
      );
      await page.goto("/settings/library");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.keyboard.press(
        look.platform === "macos" ? "Meta+k" : "Control+k",
      );
      const quickOpen = page.getByRole("dialog", { name: "Quick open" });
      await quickOpen.getByRole("combobox").fill("Browse");
      await quickOpen
        .getByRole("group", { name: "Actions" })
        .getByRole("option", { name: /Browse/u })
        .first()
        .click();
      await expect.poll(() => pathOf(page)).toBe("/browse");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      await tabOf(page, "Settings").click();

      await expect.poll(() => pathOf(page)).toBe(look.settingsOpensOn);
      await expect
        .poll(() => tabsShown(page))
        .toEqual({
          chosen: ["settings"],
          current: ["settings"],
        });
    });

    test("opens the scrolled Library again in place, as any link to it does", async ({
      page,
    }, testInfo) => {
      onlyWhereItIsDrawn(look, testInfo);
      test.skip(!look.opensAgain, "goes to its top instead");
      await page.goto("/");
      await libraryShown(page);
      await scrollLibraryDown(page);
      const before = await historyPlaceOf(page);

      await tabOf(page, "Library").click();

      const heading = page.getByRole("heading", { level: 1, name: "Library" });
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();
      const after = await historyPlaceOf(page);
      expect(pathOf(page)).toBe("/");
      expect([after.length, after.index]).toEqual([
        before.length,
        before.index,
      ]);
    });
  });
}
