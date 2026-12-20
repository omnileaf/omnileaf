import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures.ts";

export function tabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Categories" });
}

export function chosenTab(page: Page, name: string): Locator {
  return tabs(page).getByRole("tab", { name });
}

export async function expectChosen(page: Page, name: string): Promise<void> {
  await expect(chosenTab(page, name)).toHaveAttribute("aria-selected", "true");
}

export function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

export async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page)).toBeVisible();
}

export async function scrolledBy(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.scrollTop);
}

export async function scrollTo(page: Page, top: number): Promise<void> {
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to });
  }, top);
}
