import type { Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { keepNotices } from "./notice-shown.ts";
import { BOOK_ID, readerBook, servePages } from "./reader-book.ts";

const PAGES = 4;
const LIGHT_INK = "rgb(255, 255, 255)";
const DARK_INK = "rgb(0, 0, 0)";
const ON_ITS_SIDE = { width: 844, height: 390 };
const BOOK = readerBook(
  { reading: { state: "started", page: 2 }, startPage: 1 },
  PAGES,
);

test.describe("a notice in an iPhone's reader", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.use({
    platform: "ios",
    viewport: { width: 390, height: 844 },
    backend: { ...DEFAULT_BACKEND, openBook: () => BOOK },
  });

  async function openWith(
    page: Page,
    controls: "dark" | "matchApp",
  ): Promise<void> {
    await page.addInitScript((look) => {
      localStorage.setItem("omnileaf.readerHints.resumeNotice", "on");
      localStorage.setItem("omnileaf.readerSettings.all", look);
    }, JSON.stringify({ controls }));
    await keepNotices(page);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
  }

  for (const { app, controls, ink } of [
    { app: "light", controls: "dark", ink: LIGHT_INK },
    { app: "dark", controls: "dark", ink: LIGHT_INK },
    { app: "light", controls: "matchApp", ink: DARK_INK },
    { app: "dark", controls: "matchApp", ink: LIGHT_INK },
  ] as const) {
    test(`is as dark or light as its controls: ${controls} controls in the ${app} app`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: app });
      await openWith(page, controls);
      const words = page.getByText("Back on page 2 of 4");

      await expect(words).toBeVisible();
      await expect(words).toHaveCSS("color", ink);

      await page.setViewportSize(ON_ITS_SIDE);
      await expect(words).toHaveCSS("color", ink);
    });
  }
});
