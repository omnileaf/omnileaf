import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  literalColour,
  setAndroidFontSize,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const PHONE_ON_ITS_SIDE = { width: 800, height: 360 } as const;
const SMALLEST_UPRIGHT = { width: 600, height: 600 } as const;
const RAIL = 96;
const RAIL_ON_A_PHONE = 88;
const SIDE_BAR = 232;
const ICON = 24;
const PILL = { width: 56, height: 32 } as const;
const FIRST_PILL_TOP = 20;
const PITCH = 68;
const SETTINGS_PILL_FROM_THE_FOOT = 112;
const NAME_SPACING = "0.5px";
const LARGER = 1.3;
const LARGER_PITCH = 68.8;
const LARGER_NAME_SPACING = 0.65;
const PAGES = ["/", "/browse", "/history", "/settings"] as const;
const NAMES = ["Library", "Browse", "History", "Settings"] as const;

function rail(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function section(page: Page, name: string): Locator {
  return rail(page).getByRole("link", { name, exact: true });
}

function pill(page: Page, name: string): Locator {
  return section(page, name).locator('[data-slot="navigation-pill"]');
}

async function open(page: Page, path = "/"): Promise<void> {
  await serveSampleArt(page);
  await page.goto(path);
  await expect(section(page, "Library")).toBeVisible();
  await settle(rail(page));
}

test.describe("the rail of an Android tablet", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: sampleLibraryOn("android"),
  });

  for (const path of PAGES) {
    test(`is 96 wide, filled and without a line beside ${path}`, async ({
      page,
    }) => {
      await open(page, path);

      expect(await boxOf(rail(page))).toEqual({
        x: 0,
        y: 0,
        width: RAIL,
        height: UPRIGHT.height,
      });
      await expect(rail(page)).toHaveCSS(
        "background-color",
        await literalColour(page, "var(--native-color-tab-bar)"),
      );
      await expect(rail(page)).toHaveCSS("border-inline-end-width", "0px");
      expect((await boxOf(page.locator("main"))).x).toBe(RAIL);
    });
  }

  test("stacks its sections from the top, with Settings at the foot", async ({
    page,
  }) => {
    await open(page);

    for (const [index, name] of NAMES.slice(0, -1).entries()) {
      const drawn = await boxOf(pill(page, name));
      expect(drawn).toEqual({
        x: (RAIL - PILL.width) / 2,
        y: FIRST_PILL_TOP + index * PITCH,
        ...PILL,
      });
    }
    expect((await boxOf(pill(page, "Settings"))).y).toBe(
      UPRIGHT.height - SETTINGS_PILL_FROM_THE_FOOT,
    );
    const icon = await boxOf(
      section(page, "Browse").locator("[data-icon]").first(),
    );
    expect([icon.width, icon.height]).toEqual([ICON, ICON]);
  });

  test("names the open section in the phone's colours, weight and spacing", async ({
    page,
  }) => {
    await open(page);

    const [current, other, filled] = await Promise.all(
      ["on-tab-bar-current", "on-tab", "tab-pill"].map((name) =>
        literalColour(page, `var(--native-color-${name})`),
      ),
    );
    await expect(section(page, "Library")).toHaveCSS("color", current ?? "");
    await expect(section(page, "Browse")).toHaveCSS("color", other ?? "");
    await expect(pill(page, "Library")).toHaveCSS(
      "background-color",
      filled ?? "",
    );
    for (const name of ["Library", "Browse"]) {
      await expect(section(page, name)).toHaveCSS("font-weight", "500");
      await expect(rail(page).getByText(name, { exact: true })).toHaveCSS(
        "letter-spacing",
        NAME_SPACING,
      );
    }
  });

  for (const by of ["the app's text size", "Android's font size"] as const) {
    test(`grows only its names, and the space between their letters, at 130% by ${by}`, async ({
      page,
      browserName,
      isMobile,
    }) => {
      const isAndroids = by === "Android's font size";
      test.skip(
        isAndroids && (browserName !== "chromium" || !isMobile),
        "only a mobile Chromium zooms type alone",
      );
      if (!isAndroids) {
        await setTextScale(page, LARGER);
      }
      await open(page);
      if (isAndroids) {
        await setAndroidFontSize(page, LARGER);
      }

      for (const [index, name] of NAMES.slice(0, -1).entries()) {
        expect((await boxOf(pill(page, name))).y).toBeCloseTo(
          FIRST_PILL_TOP + index * LARGER_PITCH,
          0,
        );
      }
      const spacing = await rail(page)
        .getByText("Library", { exact: true })
        .evaluate((name) =>
          Number.parseFloat(getComputedStyle(name).letterSpacing),
        );
      expect(spacing).toBeCloseTo(LARGER_NAME_SPACING, 2);
    });
  }

  test("becomes the side bar when the tablet is turned, and the rail again", async ({
    page,
  }) => {
    await open(page);

    await page.setViewportSize(SIDEWAYS);
    await expect
      .poll(async () => (await boxOf(rail(page))).width)
      .toBe(SIDE_BAR);
    await expect(rail(page)).toHaveCSS("border-inline-end-width", "1px");
    await expect(rail(page).getByText("Omnileaf")).toBeVisible();

    await page.setViewportSize(UPRIGHT);
    await expect.poll(async () => (await boxOf(rail(page))).width).toBe(RAIL);
    await expect(section(page, "Library")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("shows every section in the lowest window it is drawn in, at the largest text", async ({
    page,
  }) => {
    await page.setViewportSize(SMALLEST_UPRIGHT);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await open(page);

    for (const name of NAMES) {
      await expect(section(page, name)).toBeInViewport({ ratio: 1 });
    }
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`breaks no accessibility rule in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await open(page);

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test("stays as it was on a phone held on its side", async ({ page }) => {
    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await open(page);

    expect((await boxOf(rail(page))).width).toBe(RAIL_ON_A_PHONE);
    await expect(rail(page)).toHaveCSS("border-inline-end-width", "1px");
  });
});
