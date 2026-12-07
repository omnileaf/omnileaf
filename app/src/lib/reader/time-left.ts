import { m } from "#lib/paraglide/messages.js";

const SECONDS_IN_A_MINUTE = 60;
const MINUTES_IN_AN_HOUR = 60;

export function timeLeftWords(secondsLeft: number): string {
  if (secondsLeft < SECONDS_IN_A_MINUTE) {
    return m.reader_time_left_short();
  }
  const minutesLeft = Math.round(secondsLeft / SECONDS_IN_A_MINUTE);
  if (minutesLeft < MINUTES_IN_AN_HOUR) {
    return m.reader_time_left({ minutes: minutesLeft });
  }
  const hours = Math.floor(minutesLeft / MINUTES_IN_AN_HOUR);
  const minutes = minutesLeft % MINUTES_IN_AN_HOUR;
  return minutes === 0
    ? m.reader_time_left_hours({ hours })
    : m.reader_time_left_hours_and_minutes({ hours, minutes });
}
