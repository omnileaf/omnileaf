import { assertNever } from "#lib/assert-never.ts";
import { m } from "#lib/paraglide/messages.js";
import { dateLocale } from "#lib/general/date-locale.ts";

import type { ScreenshotModeActivity } from "./screenshot-mode";

export function timeOfDay(
  instant: number,
  hourCycle: Intl.LocaleHourCycleKey | undefined,
): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    hour: "numeric",
    minute: "2-digit",
    ...(hourCycle === undefined ? {} : { hourCycle }),
  }).format(instant);
}

export function screenshotModeSummary(
  activity: ScreenshotModeActivity,
  hourCycle?: Intl.LocaleHourCycleKey,
): string {
  switch (activity.kind) {
    case "off":
      return m.switch_off();
    case "on":
      return m.switch_on();
    case "onUntil":
      return m.screenshot_mode_summary_on_until({
        time: timeOfDay(activity.turnsOffAt, hourCycle),
      });
    default:
      return assertNever(activity);
  }
}

export function screenshotModeTrayState(
  activity: ScreenshotModeActivity,
  hourCycle?: Intl.LocaleHourCycleKey,
): string {
  return activity.kind === "onUntil"
    ? m.tray_screenshot_mode_on_until({
        time: timeOfDay(activity.turnsOffAt, hourCycle),
      })
    : screenshotModeSummary(activity);
}
