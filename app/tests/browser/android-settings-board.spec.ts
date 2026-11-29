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

test.describe(
  "Permissions on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("lists only the permissions Omnileaf asks for today", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const rows = page
        .getByRole("list", { name: "Permissions" })
        .getByRole("listitem");

      await expect(rows).toHaveCount(2);
      await expect(page.getByText("Local network")).toHaveCount(0);
      await expect(page.getByText("Camera")).toHaveCount(0);
    });

    test("sets Open Android settings as a one-line row, a 24px gear before words 56px in", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const row = page.getByRole("button", { name: /Open Android settings/ });
      const gear = await boxOf(row.locator("[data-icon=settings]"));
      const words = await boxOf(
        row.getByText("Open Android settings", { exact: true }),
      );

      await expect(row).toHaveAccessibleName("Open Android settings");
      expect((await boxOf(row)).height).toBeCloseTo(56, 0);
      expect(gear).toMatchObject({ x: 16, width: 24, height: 24 });
      expect(words.x).toBeCloseTo(56, 0);
    });

    test("sets each permission's state in 11/16 type, centred on its row", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const row = page
        .getByRole("list", { name: "Permissions" })
        .getByRole("listitem")
        .filter({ hasText: "Notifications" });
      const state = row.locator("[data-slot=state]");
      const rowBox = await boxOf(row);
      const stateBox = await boxOf(state);

      await expect(state).toHaveCSS("font-size", "11px");
      await expect(state).toHaveCSS("line-height", "16px");
      expect(stateBox.y + stateBox.height / 2).toBeCloseTo(
        rowBox.y + rowBox.height / 2,
        0,
      );
    });
  },
);

test.describe(
  "Storage on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("sets each cache as a 72px row with Clear 24px in from the end", async ({
      page,
    }) => {
      await page.goto("/settings/storage");
      const clear = page.getByRole("button", { name: "Clear Covers" });
      const row = clear.locator("xpath=..");
      const rowBox = await boxOf(row);
      const clearBox = await boxOf(clear);

      expect(rowBox.height).toBeCloseTo(72, 0);
      expect(
        rowBox.x + rowBox.width - (clearBox.x + clearBox.width),
      ).toBeCloseTo(24, 0);
    });
  },
);
