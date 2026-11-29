import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const TITLE_BELOW_BAR = 4;
const INTRO_TYPE = { size: "14px", lineHeight: "20px" } as const;

const SUB_PAGES = [
  "/settings/storage",
  "/settings/about",
  "/settings/privacy/permissions",
  "/settings/library/tags",
] as const;

const INTROS = [
  {
    route: "/settings/privacy/screenshot-mode",
    text: /^Swaps names and covers for stand-ins/,
  },
  {
    route: "/settings/about/report",
    text: /^Nothing is sent until you choose/,
  },
  {
    route: "/settings/about/reports",
    text: /^Each report has a random code/,
  },
  {
    route: "/settings/advanced/animations",
    text: /^All four are on until you turn them off/,
  },
] as const;

function topAppBar(page: Page): Locator {
  return page.getByRole("main").locator("[data-title-bar]");
}

async function barBottom(page: Page): Promise<number> {
  const bar = await boxOf(topAppBar(page));
  return bar.y + bar.height;
}

test.describe(
  "the Settings pages on an Android phone, as their boards draw them",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("starts the Settings list right under its top app bar", async ({
      page,
    }) => {
      await page.goto("/settings");
      const heading = await boxOf(page.getByRole("heading", { name: "App" }));

      expect(heading.y).toBeCloseTo(await barBottom(page), 0);
    });

    for (const route of SUB_PAGES) {
      test(`sets ${route}'s large title 4px under its top app bar`, async ({
        page,
      }) => {
        await page.goto(route);
        const title = await boxOf(page.getByRole("heading", { level: 1 }));

        expect(title.y - (await barBottom(page))).toBeCloseTo(
          TITLE_BELOW_BAR,
          0,
        );
      });
    }

    test("draws the Settings rows' leading icons in the muted colour", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page.getByRole("link", { name: /General/ });
      const summary = row.getByText(/opens to/);
      const icon = row.locator("[data-icon]");

      await expect(icon).toHaveCSS(
        "color",
        await summary.evaluate((element) => getComputedStyle(element).color),
      );
    });

    for (const { route, text } of INTROS) {
      test(`sets ${route}'s intro at 14/20`, async ({ page }) => {
        await page.goto(route);
        const intro = page.getByText(text);

        await expect(intro).toHaveCSS("font-size", INTRO_TYPE.size);
        await expect(intro).toHaveCSS("line-height", INTRO_TYPE.lineHeight);
      });
    }
  },
);
