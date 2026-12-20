import { resolve } from "$app/paths";

import type { SettingsPage, SettingsSubPage } from "./sections";

const SUB_PAGE_SEGMENTS = 5;

function isSubPage(page: SettingsPage): page is SettingsSubPage {
  return page.split("/").length === SUB_PAGE_SEGMENTS;
}

/** Narrows the page before `resolve`, which checks a union of routes only up to 25 members. */
export function settingsHref(page: SettingsPage): ReturnType<typeof resolve> {
  return isSubPage(page) ? resolve(page) : resolve(page);
}
