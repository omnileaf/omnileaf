import {
  BookOpen,
  Clock,
  Compass,
  FolderOpen,
  Info,
  Languages,
  Palette,
  Settings,
  Shield,
  SquareTerminal,
} from "@lucide/svelte";

import type { IconName } from "#lib/icons/names.ts";
import type { FilterCondition } from "#lib/library/library-listing.ts";
import { m } from "#lib/paraglide/messages.js";
import type { SettingsRoute } from "#lib/settings/sections.ts";

export interface Place {
  readonly route:
    | "/(app)"
    | "/(app)/browse"
    | "/(app)/history"
    | "/(app)/settings"
    | SettingsRoute;
  readonly label: () => string;
  readonly within: (() => string) | undefined;
  readonly icon: typeof Settings;
  readonly iconName: IconName;
}

export const PLACES: readonly Place[] = [
  {
    route: "/(app)",
    label: m.library_title,
    within: undefined,
    icon: BookOpen,
    iconName: "library",
  },
  {
    route: "/(app)/browse",
    label: m.browse_title,
    within: undefined,
    icon: Compass,
    iconName: "compass",
  },
  {
    route: "/(app)/history",
    label: m.history_title,
    within: undefined,
    icon: Clock,
    iconName: "history",
  },
  {
    route: "/(app)/settings",
    label: m.settings_title,
    within: undefined,
    icon: Settings,
    iconName: "settings",
  },
  {
    route: "/(app)/settings/library",
    label: m.library_title,
    within: m.settings_title,
    icon: FolderOpen,
    iconName: "folder-open",
  },
  {
    route: "/(app)/settings/appearance",
    label: m.appearance_title,
    within: m.settings_title,
    icon: Palette,
    iconName: "palette",
  },
  {
    route: "/(app)/settings/privacy",
    label: m.privacy_title,
    within: m.settings_title,
    icon: Shield,
    iconName: "shield",
  },
  {
    route: "/(app)/settings/general",
    label: m.general_title,
    within: m.settings_title,
    icon: Languages,
    iconName: "languages",
  },
  {
    route: "/(app)/settings/advanced",
    label: m.advanced_title,
    within: m.settings_title,
    icon: SquareTerminal,
    iconName: "square-terminal",
  },
  {
    route: "/(app)/settings/about",
    label: m.about_title,
    within: m.settings_title,
    icon: Info,
    iconName: "info",
  },
];

export function placesMatching(text: string, locale: string): readonly Place[] {
  const wanted = text.trim().toLocaleLowerCase(locale);
  return PLACES.filter((place) =>
    [place.label(), place.within?.() ?? ""].some((name) =>
      name.toLocaleLowerCase(locale).includes(wanted),
    ),
  );
}

export interface LibraryState {
  readonly state: FilterCondition;
  readonly label: () => string;
}

export const LIBRARY_STATES: readonly LibraryState[] = [
  { state: "unread", label: m.quick_open_show_unread },
  { state: "started", label: m.quick_open_show_started },
  { state: "finished", label: m.quick_open_show_finished },
];

export function libraryStatesMatching(
  text: string,
  locale: string,
): readonly LibraryState[] {
  const wanted = text.trim().toLocaleLowerCase(locale);
  return LIBRARY_STATES.filter((one) =>
    one.label().toLocaleLowerCase(locale).includes(wanted),
  );
}
