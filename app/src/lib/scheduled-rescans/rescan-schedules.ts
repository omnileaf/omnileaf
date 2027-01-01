import { m } from "#lib/paraglide/messages.js";

export const RESCAN_SCHEDULES = ["everyDay", "off"] as const;

export type RescanScheduleName = (typeof RESCAN_SCHEDULES)[number];

export const RESCAN_SCHEDULE_NAMES = {
  everyDay: m.library_rescan_schedule_every_day,
  off: m.library_rescan_schedule_off,
} satisfies Record<RescanScheduleName, () => string>;
