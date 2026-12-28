import type { Locator, Page } from "@playwright/test";

import type { InterfaceError } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  isUncovered,
} from "./fixtures.ts";
import { stopTheClock } from "./stopped-clock.ts";

const UNDO_WINDOW_MS = 10_000;
const SLIDES_OUT_MS = 500;

export const WRITE_REFUSED = new CommandFailure({
  code: "internal",
  message: "the catalog couldn't be written",
});

export function refused(): never {
  throw WRITE_REFUSED;
}

export class ErrorReports {
  readonly offered: InterfaceError[] = [];

  readonly offer: FakeBackend["offerInterfaceErrorReport"] = (error) => {
    this.offered.push(error);
    return DEFAULT_BACKEND.offerInterfaceErrorReport(error);
  };

  clear(): void {
    this.offered.length = 0;
  }
}

export function notices(page: Page): Locator {
  return page
    .getByRole("region", { name: /^Notifications/u })
    .getByRole("listitem");
}

export async function expectTheFailureSaidIn(
  page: Page,
  container: Locator,
  failure: string,
  reports?: ErrorReports,
): Promise<void> {
  const alert = container.getByRole("alert");
  await expect(alert).toHaveText(failure);
  await expect(alert).toBeInViewport({ ratio: 1 });
  await framesPassed(page);
  expect(await isUncovered(alert)).toBe(true);
  await expect(notices(page).filter({ hasText: failure })).toHaveCount(0);
  await expect(page.getByText(failure)).toHaveCount(1);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(reports?.offered ?? []).toEqual([]);
}

export async function expectOnlyTheFailureNotice(
  page: Page,
  failure: string,
  reports: ErrorReports,
  shownBefore = 0,
): Promise<void> {
  await expect(notices(page).filter({ hasText: failure })).toHaveCount(1);
  await framesPassed(page);
  await expect(notices(page).filter({ hasText: failure })).toHaveCount(1);
  await expect(notices(page)).toHaveCount(shownBefore + 1);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(reports.offered).toEqual([]);
}

/** A click leaves the test's mouse where it pressed, and a notice that rises under a resting mouse holds as a hovered one should, so the mouse moves off first. */
export async function expectTheNoticeToLapse(
  page: Page,
  failure: string,
): Promise<void> {
  const notice = notices(page).filter({ hasText: failure });
  await expect(notice).toHaveCount(1);
  await page.mouse.move(0, 0);
  await stopTheClock(page, UNDO_WINDOW_MS / 2);
  await page.clock.runFor(SLIDES_OUT_MS);
  await expect(notice).toHaveCount(1);
  await page.clock.runFor(UNDO_WINDOW_MS);
  await expect(notice).toHaveCount(0);
}

export async function expectTheNoticeToStay(
  page: Page,
  failure: string,
): Promise<void> {
  const notice = notices(page).filter({ hasText: failure });
  await expect(notice.first()).toBeVisible();
  await page.clock.runFor(UNDO_WINDOW_MS * 2);
  await expect(notice.first()).toBeVisible();
}
