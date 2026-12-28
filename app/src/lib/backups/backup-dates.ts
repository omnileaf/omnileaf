import { dateLocale } from "#lib/general/date-locale.ts";
import { m } from "#lib/paraglide/messages.js";

const DAYS_NAMED_BY_WEEKDAY = 6;

export interface Clock {
  readonly now: number;
  readonly hourCycle?: Intl.LocaleHourCycleKey | undefined;
}

/** Whole calendar days in this device's time zone from the day of `atMs` to the day of `now`. */
export function daysBefore(atMs: number, now: number): number {
  const day = (instant: number): number => {
    const at = new Date(instant);
    return Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  };
  return Math.round((day(now) - day(atMs)) / 86_400_000);
}

function timeOf(atMs: number, hourCycle: Clock["hourCycle"]): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    hour: "numeric",
    minute: "2-digit",
    ...(hourCycle === undefined ? {} : { hourCycle }),
  }).format(atMs);
}

function dayOf(atMs: number, daysAgo: number): string {
  return daysAgo <= DAYS_NAMED_BY_WEEKDAY
    ? new Intl.DateTimeFormat(dateLocale(), { weekday: "long" }).format(atMs)
    : new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(atMs);
}

/** When a backup was made, as "Today, 14:02", "Yesterday, 22:10", a weekday in the last week, or the date. */
export function backupWhen(atMs: number, { now, hourCycle }: Clock): string {
  const daysAgo = daysBefore(atMs, now);
  const time = timeOf(atMs, hourCycle);
  if (daysAgo < 0) {
    return madeOn(atMs, hourCycle);
  }
  if (daysAgo === 0) {
    return m.backups_today_at({ time });
  }
  if (daysAgo === 1) {
    return m.backups_yesterday_at({ time });
  }
  return m.backups_day_at({ day: dayOf(atMs, daysAgo), time });
}

/** The Settings row's "Last backup today, 14:02", which lowers today and yesterday into the sentence. */
export function lastBackupSummary(
  atMs: number,
  { now, hourCycle }: Clock,
): string {
  const daysAgo = daysBefore(atMs, now);
  const time = timeOf(atMs, hourCycle);
  if (daysAgo === 0) {
    return m.backups_summary_today({ time });
  }
  if (daysAgo === 1) {
    return m.backups_summary_yesterday({ time });
  }
  return m.backups_summary_on({ when: backupWhen(atMs, { now, hourCycle }) });
}

/** The day and time a backup was made in full, for the restore preview's "Made" row. */
export function madeOn(atMs: number, hourCycle: Clock["hourCycle"]): string {
  return m.backups_day_at({
    day: new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(
      atMs,
    ),
    time: timeOf(atMs, hourCycle),
  });
}

/** The day an app-named backup gives as `2026-12-20`, which is that day wherever it is read. */
export function namedDay(day: string): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(day));
}

export function longDate(atMs: number): string {
  return new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" }).format(
    atMs,
  );
}
