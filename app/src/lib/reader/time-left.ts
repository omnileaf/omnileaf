import { wholeHoursAndMinutes } from "#lib/history/reading-time.ts";
import { m } from "#lib/paraglide/messages.js";

export function timeLeftWords(secondsLeft: number): string {
  const { hours, minutes } = wholeHoursAndMinutes(secondsLeft);
  if (hours === 0 && minutes === 0) {
    return m.reader_time_left_short();
  }
  if (hours === 0) {
    return m.reader_time_left({ minutes });
  }
  return minutes === 0
    ? m.reader_time_left_hours({ hours })
    : m.reader_time_left_hours_and_minutes({ hours, minutes });
}
