import type { Locator } from "@playwright/test";

/** The button that keeps the chosen reading order, which an Android phone's page calls Done. */
export function saveButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^(?:Save|Done)$/u });
}

/** The button that leaves the reading order as it was, which on an Android phone's page is the back arrow. */
export function leaveButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^(?:Cancel|Back)$/u });
}
