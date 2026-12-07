import type { BookKind } from "#lib/ipc/bindings.ts";
import { wholeHoursAndMinutes } from "#lib/history/reading-time.ts";
import { m } from "#lib/paraglide/messages.js";

export function timeLeftWords(
  secondsLeft: number,
  kind: BookKind | null,
): string {
  const scope = kind === "chapter" ? "chapter" : "book";
  const { hours, minutes } = wholeHoursAndMinutes(secondsLeft);
  if (hours === 0 && minutes === 0) {
    return m.reader_time_left_short({ scope });
  }
  if (hours === 0) {
    return m.reader_time_left({ minutes, scope });
  }
  return minutes === 0
    ? m.reader_time_left_hours({ hours, scope })
    : m.reader_time_left_hours_and_minutes({ hours, minutes, scope });
}
