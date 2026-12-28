import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { expect } from "./fixtures.ts";

type StepButtonNames = Pick<
  typeof english,
  "first_launch_get_started" | "first_launch_continue"
>;

/** Leaves the pointer over nothing, since a button resting under it would open its tooltip on a slow run. */
export async function goToStep(
  page: Page,
  step: number,
  messages: StepButtonNames = english,
): Promise<void> {
  const leaveWith = [
    messages.first_launch_get_started,
    messages.first_launch_continue,
    messages.first_launch_continue,
    messages.first_launch_continue,
  ];
  await page.goto("/first-launch");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  for (const name of leaveWith.slice(0, step)) {
    await page
      .getByRole("main")
      .getByRole("button", { name, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  }
  await page.mouse.move(0, 0);
}

type ReturningNames = Pick<
  typeof english,
  | "first_launch_get_started"
  | "first_launch_used_before"
  | "first_launch_back_title"
  | "first_launch_back_restore"
  | "first_launch_backup_title"
  | "first_launch_backups_here_title"
>;

/** The steps only an Android phone shows, on a sample whose home folder holds an earlier install's backups. */
export const RETURNING_STEPS = [
  "welcome back",
  "your backup",
  "backups are here",
] as const;

export async function goToReturningStep(
  page: Page,
  step: (typeof RETURNING_STEPS)[number],
  messages: ReturningNames = english,
): Promise<void> {
  const press = (name: string): Promise<void> =>
    page.getByRole("main").getByRole("button", { name }).first().click();
  const arrived = (name: string): Promise<void> =>
    expect(page.getByRole("heading", { level: 1, name })).toBeFocused();
  await page.goto("/first-launch");
  if (step === "backups are here") {
    await press(messages.first_launch_get_started);
    await arrived(messages.first_launch_backups_here_title);
    return;
  }
  await press(messages.first_launch_used_before);
  await arrived(messages.first_launch_back_title);
  if (step === "your backup") {
    await press(messages.first_launch_back_restore);
    await arrived(messages.first_launch_backup_title);
  }
}

export function folderRow(page: Page, name: string): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("listitem")
    .filter({ hasText: name });
}

export async function openFolderGuide(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "How should my folders look?" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "How folders are read" }),
  ).toBeFocused();
}
