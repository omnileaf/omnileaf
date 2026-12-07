import { m } from "#lib/paraglide/messages.js";

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

export interface HoursAndMinutes {
  readonly hours: number;
  readonly minutes: number;
}

export function wholeHoursAndMinutes(seconds: number): HoursAndMinutes {
  const totalMinutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return {
    hours: Math.floor(totalMinutes / MINUTES_PER_HOUR),
    minutes: totalMinutes % MINUTES_PER_HOUR,
  };
}

export function readingTime(seconds: number): string {
  const { hours, minutes } = wholeHoursAndMinutes(seconds);
  if (hours === 0 && minutes === 0) {
    return m.history_under_a_minute();
  }
  if (hours === 0) {
    return m.history_minutes({ minutes });
  }
  return minutes === 0
    ? m.history_hours({ hours })
    : m.history_hours_and_minutes({ hours, minutes });
}
