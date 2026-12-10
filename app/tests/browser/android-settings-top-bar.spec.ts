import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, test, tokenColour } from "./fixtures.ts";

const STATUS_BAR = 24;
const TOP_APP_BAR = 64;
const TITLE_UNDER_BAR = 4;
const SHORT_PHONE = { width: 412, height: 600 };
const SCROLLED_PAST_TITLE = 400;
const PHONE_STATUS_BAR = 68;
const PRESSED_CORNER = "8px";
const TOOLTIP_UNDER_THE_BAR = 24;

const PAGES = [
  { route: "/settings", title: "Settings" },
  { route: "/settings/about/licences", title: "Open-source licences" },
] as const;

const TITLED_PAGES = [
  {
    route: "/settings/privacy",
    title: "Privacy and security",
    shape: "a short page",
  },
  {
    route: "/settings/about/licences",
    title: "Open-source licences",
    shape: "a long page",
  },
  {
    route: "/settings/reading",
    title: "Reader",
    shape: "a page with a description under its title",
  },
  {
    route: "/settings/privacy/permissions",
    title: "Permissions",
    shape: "a page two levels deep",
  },
] as const;

async function openUnderStatusBar(page: Page, route: string): Promise<void> {
  await page.setViewportSize(SHORT_PHONE);
  await page.addInitScript((top) => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty(
        "--system-inset-top",
        `${String(top)}px`,
      );
    });
  }, STATUS_BAR);
  await page.goto(route);
}

async function holdDown(page: Page, target: Locator): Promise<void> {
  const box = await boxOf(target);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
}

async function holdFingerOn(target: Locator): Promise<void> {
  await target.dispatchEvent("pointerdown", {
    pointerType: "touch",
    isPrimary: true,
  });
}

function topAppBar(page: Page): Locator {
  return page.getByRole("main").locator("[data-title-bar]");
}

async function scrollPastTitle(page: Page): Promise<void> {
  await page.getByRole("main").evaluate((main, top) => {
    main.scrollTo({ top });
  }, SCROLLED_PAST_TITLE);
}

test.describe(
  "the Settings top app bar on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's top app bar");
    });

    for (const { route, title } of PAGES) {
      test(`rests on ${route} with nothing drawn behind the status bar`, async ({
        page,
      }) => {
        await openUnderStatusBar(page, route);
        const bar = topAppBar(page);

        await expect(
          page.getByRole("heading", { level: 1, name: title }),
        ).toBeVisible();
        await expect(bar).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      });

      test(`fills the status bar and the bar on ${route} once rows scroll under it`, async ({
        page,
      }) => {
        await openUnderStatusBar(page, route);
        const bar = topAppBar(page);

        await scrollPastTitle(page);

        await expect(bar).toHaveCSS(
          "background-color",
          await tokenColour(page, "--native-color-top-bar-scrolled"),
        );
        await expect(bar.getByText(title, { exact: true })).toHaveCSS(
          "opacity",
          "1",
        );
        const box = await boxOf(bar);
        expect(box.y).toBeCloseTo(0, 0);
        expect(box.height).toBeCloseTo(STATUS_BAR + TOP_APP_BAR, 0);
      });
    }

    for (const { route, title, shape } of TITLED_PAGES) {
      test(`rests the large title 4px under the top app bar on ${shape}`, async ({
        page,
      }) => {
        await openUnderStatusBar(page, route);

        const heading = await boxOf(
          page.getByRole("heading", { level: 1, name: title }),
        );

        expect(heading.y).toBe(STATUS_BAR + TOP_APP_BAR + TITLE_UNDER_BAR);
      });
    }

    test("rests the large title right under the top app bar at the largest text size, where it fills the medium bar's title row", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.localStorage.setItem("omnileaf.textSize", "largest");
      });
      await openUnderStatusBar(page, "/settings/accessibility");
      const title = page.getByRole("heading", {
        level: 1,
        name: "Accessibility",
      });

      const heading = await boxOf(title);

      await expect(title).toHaveCSS("line-height", "41.6px");
      expect(heading.y).toBe(STATUS_BAR + TOP_APP_BAR);
    });

    test("draws the held way back with 8px corners, as the reader's and the series page's are", async ({
      page,
    }) => {
      await openUnderStatusBar(page, "/settings/library");
      const back = topAppBar(page).getByRole("link", {
        name: "Back to Settings",
      });

      await holdDown(page, back);

      await expect(back).toHaveCSS("border-top-left-radius", PRESSED_CORNER);
      await page.mouse.up();
    });

    test("names the held way back in a tooltip under the bar, clear of the status bar", async ({
      page,
    }) => {
      await page.setViewportSize(SHORT_PHONE);
      await page.addInitScript((top) => {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.setProperty(
            "--system-inset-top",
            `${String(top)}px`,
          );
        });
      }, PHONE_STATUS_BAR);
      await page.goto("/settings/library");
      const back = topAppBar(page).getByRole("link", {
        name: "Back to Settings",
      });
      const tooltip = page
        .getByText("Back to Settings", { exact: true })
        .locator("..");

      await holdFingerOn(back);
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toHaveCSS("opacity", "1");

      const bar = await boxOf(topAppBar(page));
      const box = await boxOf(tooltip);
      expect(box.y).toBeGreaterThanOrEqual(PHONE_STATUS_BAR);
      expect(box.y - (bar.y + bar.height)).toBeCloseTo(
        TOOLTIP_UNDER_THE_BAR,
        0,
      );
    });

    test("keeps the way back in the bar while a page scrolls", async ({
      page,
    }) => {
      await openUnderStatusBar(page, "/settings/about/licences");

      await scrollPastTitle(page);

      const back = await boxOf(
        topAppBar(page).getByRole("link", { name: "Back to About" }),
      );
      expect(back.y).toBeGreaterThanOrEqual(STATUS_BAR);
      expect(back.y + back.height).toBeLessThanOrEqual(
        STATUS_BAR + TOP_APP_BAR,
      );
    });
  },
);
