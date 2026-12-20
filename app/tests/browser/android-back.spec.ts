import type { Locator, Page } from "@playwright/test";

import { expect, onPlatform, test, testOnlyInItsWebview } from "./fixtures.ts";

const told: boolean[] = [];

testOnlyInItsWebview("android");

test.use({
  backend: {
    ...onPlatform("android").backend,
    followBackHistory: (canGoBack) => {
      told.push(canGoBack);
      return null;
    },
  },
});

test.beforeEach(() => {
  told.length = 0;
});

function tab(page: Page, name: string): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name });
}

test("tells Android where the page's history stands after each navigation", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect.poll(() => told.length).toBeGreaterThan(0);
  const onArrival = told.length;

  await page.getByRole("link", { name: /^Appearance/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeVisible();

  await expect.poll(() => told.length).toBeGreaterThan(onArrival);
});

test("tells Android it has nowhere to go back to once the Library tab steps back over several screens", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "Settings").click();
  await page.getByRole("link", { name: /^Appearance/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Appearance" }),
  ).toBeVisible();
  await expect.poll(() => told.at(-1)).toBe(true);

  await tab(page, "Library").click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await expect.poll(() => told.at(-1)).toBe(false);
});
