import type { Locator, Page } from "@playwright/test";

import {
  expect,
  finishAnimationsWithin,
  MEDIUM_MIN_WIDTH,
  viewportOf,
} from "./fixtures.ts";

export type ReadingSettingsTab = "Page" | "Controls" | "Session" | "Notes";

/** Whether an app on Android takes the test's window for a tablet and not for a phone, whichever way it is held. */
export function isTabletSized(page: Page): boolean {
  const { width, height } = viewportOf(page);
  return Math.min(width, height) >= MEDIUM_MIN_WIDTH;
}

export function readingSettingsTabs(page: Page): Locator {
  return page.getByRole("tablist", { name: "Reading settings sections" });
}

export function readingSettingsTab(
  page: Page,
  name: ReadingSettingsTab,
): Locator {
  return readingSettingsTabs(page).getByRole("tab", { name, exact: true });
}

function platformShown(page: Page): Promise<string | null> {
  return page.locator("html").getAttribute("data-platform");
}

/** Whether the page shown is the app on an Android tablet, which puts the reader's lists and settings beside the page. */
export async function isOnAndroidTablet(page: Page): Promise<boolean> {
  return (await platformShown(page)) === "android" && isTabletSized(page);
}

async function sortsIntoTabs(page: Page): Promise<boolean> {
  const platform = await platformShown(page);
  return platform === "android" || platform === "ios";
}

/** Ends the rise of the settings just opened, which stand still from the start where motion is reduced. */
async function landSettings(page: Page): Promise<void> {
  const isStill = await page.evaluate(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  if (isStill) {
    return;
  }
  const settings = page.locator("[data-reader-settings]");
  await expect
    .poll(() =>
      settings.evaluate(
        (element) => element.closest("[data-starting-style]") === null,
      ),
    )
    .toBe(true);
  await finishAnimationsWithin(settings);
}

/** Opens the tab that holds a row in the Reading settings of a phone or a tablet, which every other window shows as one list without tabs. */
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
  await landSettings(page);
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await finishAnimationsWithin(page.locator("[data-reader-settings]"));
}

/** One of the reader's settings, which a phone's sheet mostly draws as a drop-down and every wider window as radio buttons. */
export class ReaderChoice {
  readonly control: Locator;
  readonly #page: Page;
  readonly #field: Locator;
  readonly #group: Locator;

  constructor(
    scope: Locator,
    { field, group = field }: { field: string; group?: string },
  ) {
    this.#page = scope.page();
    this.#field = scope.getByRole("combobox", { name: field, exact: true });
    this.#group = scope
      .getByRole("radiogroup", { name: group, exact: true })
      .or(scope.getByRole("group", { name: group, exact: true }));
    this.control = this.#field.or(this.#group);
  }

  async choose(option: string): Promise<void> {
    await expect(this.control).toBeVisible();
    if (await this.#field.isVisible()) {
      await this.#field.click();
      await this.#page
        .getByRole("option", { name: option, exact: true })
        .click();
      await expect(this.#page.getByRole("listbox")).toHaveCount(0);
      return;
    }
    await this.#group.getByRole("radio", { name: option, exact: true }).click();
  }

  /** What has the focus of this setting while `option` is chosen, and nothing while another one is. */
  showing(option: string): Locator {
    return this.#field
      .filter({ has: this.#page.getByText(option, { exact: true }) })
      .or(
        this.#group.getByRole("radio", {
          name: option,
          exact: true,
          checked: true,
        }),
      );
  }
}

function bookmarkNotesButton(page: Page): Locator {
  return page.getByRole("button", { name: "Bookmark notes", exact: true });
}

/** The control that opens the bookmark notes: a phone's or tablet's Notes tab, or the button above the list everywhere else. */
export async function bookmarkNotesControl(page: Page): Promise<Locator> {
  return (await sortsIntoTabs(page))
    ? readingSettingsTab(page, "Notes")
    : bookmarkNotesButton(page);
}

export async function openBookmarkNotes(page: Page): Promise<void> {
  await landSettings(page);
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

/** Reads a slider, which is a range input in the sheet and an element of its own beside the page. */
export function sliderValue(slider: Locator): Promise<string | null> {
  return slider.evaluate((element) =>
    element instanceof HTMLInputElement
      ? element.value
      : element.getAttribute("aria-valuenow"),
  );
}
