import {
  ArchiveArrowUp,
  BookOpen,
  HardDrive,
  Info,
  PersonWheelchairMobility,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "@lucide/svelte";

import LibraryGlyph from "#lib/navigation/LibraryGlyph.svelte";
import type { IconName } from "#lib/icons/names.ts";
import type { Glyph } from "#lib/page/glyph.ts";
import { m } from "#lib/paraglide/messages.js";
import type { Locale } from "#lib/paraglide/runtime.js";

export type SettingsRoute =
  | "/(app)/settings/library"
  | "/(app)/settings/appearance"
  | "/(app)/settings/reading"
  | "/(app)/settings/privacy"
  | "/(app)/settings/backups"
  | "/(app)/settings/storage"
  | "/(app)/settings/general"
  | "/(app)/settings/advanced"
  | "/(app)/settings/accessibility"
  | "/(app)/settings/about";

export type SettingsSubPage =
  | "/(app)/settings/about/licences"
  | "/(app)/settings/about/report"
  | "/(app)/settings/about/reports"
  | "/(app)/settings/about/whats-new"
  | "/(app)/settings/advanced/animations"
  | "/(app)/settings/general/language"
  | "/(app)/settings/general/opens-on"
  | "/(app)/settings/general/time-format"
  | "/(app)/settings/library/adult-content"
  | "/(app)/settings/library/folders"
  | "/(app)/settings/library/hidden-types"
  | "/(app)/settings/library/tags"
  | "/(app)/settings/library/tabs"
  | "/(app)/settings/privacy/app-lock"
  | "/(app)/settings/privacy/permissions"
  | "/(app)/settings/privacy/screenshot-mode";

export type SettingsPage = "/(app)/settings" | SettingsRoute | SettingsSubPage;

export interface ParentPage {
  readonly route: SettingsPage;
  readonly title: string;
}

export interface SectionSummary {
  readonly text: string;
  readonly lang?: Locale;
  readonly isWarning?: boolean;
}

export type SectionChip = "grey" | "blue" | "green" | "orange";

export interface SettingsSection {
  readonly route: SettingsRoute;
  readonly label: () => string;
  readonly icon: Glyph;
  readonly iconName?: IconName;
  /** The colour of the section's tile in the iOS Settings list. */
  readonly chip: SectionChip;
  readonly isAndroidOnly?: boolean;
  readonly isAndroidPhoneOnly?: boolean;
}

export interface ComingSoonSection {
  readonly label: () => string;
  readonly iconName: IconName;
}

export interface SettingsGroup {
  readonly heading?: () => string;
  readonly androidHeading?: () => string;
  readonly sections: readonly SettingsSection[];
  readonly comingSoon?: readonly ComingSoonSection[];
}

export function isWithinSection(
  pathname: string,
  sectionPath: string,
): boolean {
  return pathname === sectionPath || pathname.startsWith(`${sectionPath}/`);
}

export type SectionCurrent = "page" | "true" | undefined;

export function sectionCurrent(
  pathname: string,
  sectionPath: string,
): SectionCurrent {
  if (pathname === sectionPath) {
    return "page";
  }
  return isWithinSection(pathname, sectionPath) ? "true" : undefined;
}

const GENERAL: SettingsSection = {
  route: "/(app)/settings/general",
  label: m.general_title,
  icon: Settings,
  iconName: "settings",
  chip: "grey",
};

const APPEARANCE: SettingsSection = {
  route: "/(app)/settings/appearance",
  label: m.appearance_title,
  icon: Sun,
  iconName: "sun",
  chip: "blue",
};

const LIBRARY: SettingsSection = {
  route: "/(app)/settings/library",
  label: m.library_title,
  icon: LibraryGlyph,
  iconName: "library",
  chip: "green",
};

const READING: SettingsSection = {
  route: "/(app)/settings/reading",
  label: m.reading_title,
  icon: BookOpen,
  iconName: "book-open",
  chip: "orange",
};

const ACCESSIBILITY: SettingsSection = {
  route: "/(app)/settings/accessibility",
  label: m.accessibility_title,
  icon: PersonWheelchairMobility,
  iconName: "accessibility",
  chip: "blue",
  isAndroidOnly: true,
};

const PRIVACY: SettingsSection = {
  route: "/(app)/settings/privacy",
  label: m.privacy_title,
  icon: ShieldCheck,
  iconName: "shield-check",
  chip: "blue",
};

const BACKUPS: SettingsSection = {
  route: "/(app)/settings/backups",
  label: m.backups_title,
  icon: ArchiveArrowUp,
  iconName: "archive-restore",
  chip: "grey",
  isAndroidPhoneOnly: true,
};

const STORAGE: SettingsSection = {
  route: "/(app)/settings/storage",
  label: m.storage_title,
  icon: HardDrive,
  iconName: "hard-drive",
  chip: "grey",
};

const ADVANCED: SettingsSection = {
  route: "/(app)/settings/advanced",
  label: m.advanced_title,
  icon: SlidersHorizontal,
  iconName: "sliders-horizontal",
  chip: "grey",
};

const ABOUT: SettingsSection = {
  route: "/(app)/settings/about",
  label: m.about_title,
  icon: Info,
  iconName: "info",
  chip: "grey",
};

const TRACKERS: ComingSoonSection = {
  label: m.settings_trackers_title,
  iconName: "link-2",
};

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    heading: m.settings_group_app,
    sections: [GENERAL, APPEARANCE, ACCESSIBILITY],
  },
  {
    heading: m.settings_group_reading,
    sections: [LIBRARY, READING],
    comingSoon: [TRACKERS],
  },
  {
    heading: m.settings_group_data,
    sections: [PRIVACY, BACKUPS, STORAGE, ADVANCED],
  },
  { androidHeading: m.about_title, sections: [ABOUT] },
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] =
  SETTINGS_GROUPS.flatMap(({ sections }) => sections);

export function sectionsShown(
  sections: readonly SettingsSection[],
  drawsAndroidLists: boolean,
  isAndroidPhone: boolean,
): readonly SettingsSection[] {
  return sections.filter(
    ({ isAndroidOnly, isAndroidPhoneOnly }) =>
      (drawsAndroidLists || isAndroidOnly !== true) &&
      (isAndroidPhone || isAndroidPhoneOnly !== true),
  );
}
