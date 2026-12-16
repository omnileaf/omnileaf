import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { expect } from "./fixtures.ts";

/** Every sentence the app says when it will not picture a screen, in its own words. */
const REFUSALS = [
  english.report_capture_editing,
  english.report_capture_overlay,
  english.report_capture_changing,
  english.report_capture_unavailable,
  english.report_screenshot_failed,
] as const;

const REGEXP_SYNTAX = /[.*+?^${}()|[\]\\]/gu;

export function reportCaptureControls(page: Page): Locator {
  return page.getByRole("region", { name: english.report_capture_controls });
}

function captureButton(page: Page): Locator {
  return reportCaptureControls(page).getByRole("button", {
    name: english.report_capture,
  });
}

/** Waits until capturing has left the report for the screen it starts on, since Capture shows at once and a picture taken before the move is of the report itself. */
export async function arriveToCapture(
  page: Page,
  firstScreen: RegExp,
): Promise<void> {
  await expect(page, "capturing moves to its first screen").toHaveURL(
    firstScreen,
  );
  await expect(captureButton(page)).toBeVisible();
}

/** Takes the picture and waits for its check on the report, ending at once with the app's own sentence when the picture is refused. */
export async function takeReportPicture(page: Page): Promise<Locator> {
  await captureButton(page).click();
  const check = page.getByRole("dialog", {
    name: english.report_screenshot_check,
  });
  const refusal = page.getByText(
    new RegExp(
      REFUSALS.map((sentence) =>
        sentence.replaceAll(REGEXP_SYNTAX, String.raw`\$&`),
      ).join("|"),
      "u",
    ),
  );
  await expect(check.or(refusal).first()).toBeVisible();
  if (await refusal.first().isVisible()) {
    throw new Error(
      `the picture was refused: ${await refusal.first().innerText()}`,
    );
  }
  await expect(
    check.getByRole("button", { name: english.report_screenshot_use }),
  ).toBeEnabled();
  return check;
}
