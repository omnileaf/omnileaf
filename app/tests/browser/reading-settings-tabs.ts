import type { Locator, Page } from "@playwright/test";

import { expect, MEDIUM_MIN_WIDTH, viewportOf } from "./fixtures.ts";

export type ReadingSettingsTab = "Page" | "Controls" | "Session" | "Notes";

const PHONE_PLATFORMS = ["android", "ios"];

export function readingSettingsTabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Reading settings sections" });
}

export function readingSettingsTab(
  page: Page,
  name: ReadingSettingsTab,
): Locator {
  return readingSettingsTabs(page).getByRole("tab", { name, exact: true });
}

async function sortsIntoTabs(page: Page): Promise<boolean> {
  const platform = await page.locator("html").getAttribute("data-platform");
  return (
    viewportOf(page).width < MEDIUM_MIN_WIDTH &&
    PHONE_PLATFORMS.includes(platform ?? "")
  );
}

/** Opens the tab that holds a row in a phone's Reading settings, which every wider window and other platform shows as one list without tabs. */
export async function showReadingSettingsTab(
  page: Page,
  name: ReadingSettingsTab,
): Promise<void> {
  await expect(page.locator("[data-reader-settings]")).toBeVisible();
  if (!(await sortsIntoTabs(page))) {
    await expect(readingSettingsTabs(page)).toHaveCount(0);
    return;
  }
  const tab = readingSettingsTab(page, name);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

function bookmarkNotesButton(page: Page): Locator {
  return page.getByRole("button", { name: "Bookmark notes", exact: true });
}

/** The control that opens the bookmark notes: a phone's Notes tab, or the button above the list everywhere else. */
export async function bookmarkNotesControl(page: Page): Promise<Locator> {
  return (await sortsIntoTabs(page))
    ? readingSettingsTab(page, "Notes")
    : bookmarkNotesButton(page);
}

export async function openBookmarkNotes(page: Page): Promise<void> {
  await (await bookmarkNotesControl(page)).click();
}

/** Leaves the bookmark notes for the rows of `name`, or for the whole list where there are no tabs. */
export async function leaveBookmarkNotes(
  page: Page,
  name: Exclude<ReadingSettingsTab, "Notes"> = "Page",
): Promise<void> {
  if (await sortsIntoTabs(page)) {
    await showReadingSettingsTab(page, name);
  } else {
    await bookmarkNotesButton(page).click();
  }
}
