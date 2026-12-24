import { m } from "#lib/paraglide/messages.js";

export const READING_SETTINGS_TABS = [
  "page",
  "controls",
  "session",
  "notes",
] as const;

export type ReadingSettingsTab = (typeof READING_SETTINGS_TABS)[number];

export const FIRST_TAB: ReadingSettingsTab = "page";

export const TAB_NAMES = {
  page: m.reader_settings_tab_page,
  controls: m.reader_settings_tab_controls,
  session: m.reader_settings_tab_session,
  notes: m.reader_settings_tab_notes,
} satisfies Record<ReadingSettingsTab, () => string>;
