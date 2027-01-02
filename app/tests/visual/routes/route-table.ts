import type { Platform } from "../../../src/lib/ipc/bindings.ts";

export const ROUTE_PLATFORMS = [
  "ios",
  "android",
  "windows",
] as const satisfies readonly Platform[];

export type RoutePlatform = (typeof ROUTE_PLATFORMS)[number];

export interface ShotRoute {
  readonly baseline: string;
  readonly route: string | null;
  readonly heading: string;
  readonly shownOn?: {
    readonly platforms: readonly RoutePlatform[];
    readonly reason: string;
  };
}

export interface UnshotRoute {
  readonly route: string;
  readonly reason: string;
}

export const MISSING_PAGE_HEADING = "This page doesn’t exist";

export const SHOT_ROUTES = [
  { baseline: "library", route: "/(app)", heading: "Library" },
  { baseline: "browse", route: "/(app)/browse", heading: "Browse" },
  { baseline: "history", route: "/(app)/history", heading: "History" },
  { baseline: "search", route: "/(app)/search", heading: "Search" },
  {
    baseline: "series",
    route: "/(app)/series/[id]",
    heading: "Sample Series 04",
  },
  {
    baseline: "series-edit",
    route: "/(app)/series/[id]/edit",
    heading: "Edit details",
  },
  {
    baseline: "series-volume",
    route: "/(app)/series/[id]/volume/[volume]",
    heading: "Volume 1",
  },
  { baseline: "creator", route: "/(app)/creator/[name]", heading: "Author A" },
  {
    baseline: "reader",
    route: "/read/[book]",
    heading: "Sample Series 01 v02",
  },
  {
    baseline: "reader-page",
    route: "/read/[book]",
    heading: "Sample Series 01 v02",
  },
  {
    baseline: "first-launch",
    route: "/first-launch",
    heading: "Welcome to Omnileaf",
  },
  {
    baseline: "first-launch-welcome-back",
    route: "/first-launch",
    heading: "Welcome back",
    shownOn: {
      platforms: ["android"],
      reason: "only Android phones restore a backup at first launch",
    },
  },
  {
    baseline: "first-launch-your-backup",
    route: "/first-launch",
    heading: "Your backup",
    shownOn: {
      platforms: ["android"],
      reason: "only Android phones restore a backup at first launch",
    },
  },
  {
    baseline: "first-launch-backups-here",
    route: "/first-launch",
    heading: "Backups are here",
    shownOn: {
      platforms: ["android"],
      reason: "only Android phones restore a backup at first launch",
    },
  },
  {
    baseline: "first-launch-from-your-backup",
    route: "/first-launch",
    heading: "Already have comics or books?",
    shownOn: {
      platforms: ["android"],
      reason: "only Android phones restore a backup at first launch",
    },
  },
  { baseline: "missing-page", route: null, heading: MISSING_PAGE_HEADING },
  {
    baseline: "settings",
    route: "/(app)/settings",
    heading: "Settings",
    shownOn: {
      platforms: ["ios", "android"],
      reason:
        "at desktop width the settings page opens on General, drawn as settings-general",
    },
  },
  {
    baseline: "settings-library",
    route: "/(app)/settings/library",
    heading: "Library",
  },
  {
    baseline: "settings-library-adult-content",
    route: "/(app)/settings/library/adult-content",
    heading: "18+ content",
  },
  {
    baseline: "settings-library-tabs",
    route: "/(app)/settings/library/tabs",
    heading: "Library tabs",
  },
  {
    baseline: "settings-library-tabs-opens-on",
    route: "/(app)/settings/library/tabs/opens-on",
    heading: "The library opens on",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-library-tags",
    route: "/(app)/settings/library/tags",
    heading: "Manage tags",
  },
  {
    baseline: "settings-library-folders",
    route: "/(app)/settings/library/folders",
    heading: "How folders are read",
  },
  {
    baseline: "settings-library-hidden-types",
    route: "/(app)/settings/library/hidden-types",
    heading: "Hidden file types",
  },
  {
    baseline: "settings-appearance",
    route: "/(app)/settings/appearance",
    heading: "Appearance",
  },
  {
    baseline: "settings-reading",
    route: "/(app)/settings/reading",
    heading: "Reader",
  },
  {
    baseline: "settings-reading-mode",
    route: "/(app)/settings/reading/reading-mode",
    heading: "Reading mode",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-reading-tap-zones",
    route: "/(app)/settings/reading/tap-zones",
    heading: "Tap zones",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-accessibility",
    route: "/(app)/settings/accessibility",
    heading: "Accessibility",
    shownOn: {
      platforms: ["android", "ios"],
      reason: "accessibility settings are offered on phones and tablets only",
    },
  },
  {
    baseline: "settings-general",
    route: "/(app)/settings/general",
    heading: "General",
  },
  {
    baseline: "settings-general-language",
    route: "/(app)/settings/general/language",
    heading: "Language",
    shownOn: {
      platforms: ["ios", "windows"],
      reason: "Android picks the language in a dialog on the General page",
    },
  },
  {
    baseline: "settings-general-opens-on",
    route: "/(app)/settings/general/opens-on",
    heading: "Omnileaf opens on",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-general-time-format",
    route: "/(app)/settings/general/time-format",
    heading: "Time format",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-advanced",
    route: "/(app)/settings/advanced",
    heading: "Advanced",
  },
  {
    baseline: "settings-advanced-animations",
    route: "/(app)/settings/advanced/animations",
    heading: "Animations",
  },
  {
    baseline: "settings-advanced-keep-undo",
    route: "/(app)/settings/advanced/keep-undo",
    heading: "Keep Undo for",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
  {
    baseline: "settings-backups",
    route: "/(app)/settings/backups",
    heading: "Backups",
    shownOn: {
      platforms: ["android"],
      reason: "Backups are on Android phones only",
    },
  },
  {
    baseline: "settings-storage",
    route: "/(app)/settings/storage",
    heading: "Storage",
  },
  {
    baseline: "settings-about",
    route: "/(app)/settings/about",
    heading: "About",
  },
  {
    baseline: "settings-about-whats-new",
    route: "/(app)/settings/about/whats-new",
    heading: "What’s new",
    shownOn: {
      platforms: ["android", "windows"],
      reason: "what's new is offered on Android, Linux and Windows",
    },
  },
  {
    baseline: "settings-about-whats-new-version",
    route: "/(app)/settings/about/whats-new/[version]",
    heading: "What’s new in 1.2.2",
    shownOn: {
      platforms: ["android", "windows"],
      reason: "what's new is offered on Android, Linux and Windows",
    },
  },
  {
    baseline: "settings-about-licences",
    route: "/(app)/settings/about/licences",
    heading: "Open-source licences",
  },
  {
    baseline: "settings-about-licence",
    route: "/(app)/settings/about/licences/[...package]",
    heading: "sample-crate",
  },
  {
    baseline: "settings-about-report",
    route: "/(app)/settings/about/report",
    heading: "Report a problem",
  },
  {
    baseline: "settings-about-reports",
    route: "/(app)/settings/about/reports",
    heading: "Your reports",
  },
  {
    baseline: "settings-privacy",
    route: "/(app)/settings/privacy",
    heading: "Privacy and security",
  },
  {
    baseline: "settings-privacy-app-lock",
    route: "/(app)/settings/privacy/app-lock",
    heading: "App lock",
    shownOn: {
      platforms: ["android"],
      reason: "the app lock is offered on Android only",
    },
  },
  {
    baseline: "settings-privacy-permissions",
    route: "/(app)/settings/privacy/permissions",
    heading: "Permissions",
  },
  {
    baseline: "settings-privacy-screenshot-mode",
    route: "/(app)/settings/privacy/screenshot-mode",
    heading: "Screenshot mode",
  },
  {
    baseline: "settings-privacy-screenshot-mode-turn-off-after",
    route: "/(app)/settings/privacy/screenshot-mode/turn-off-after",
    heading: "Turn off after",
    shownOn: {
      platforms: ["ios"],
      reason: "only the iPhone opens this choice as a page of its own",
    },
  },
] as const satisfies readonly ShotRoute[];

export function isRoutePlatform(
  platform: Platform | undefined,
): platform is RoutePlatform {
  return ROUTE_PLATFORMS.some((drawn) => drawn === platform);
}

export function leftOutOn(
  shot: ShotRoute,
  platform: RoutePlatform,
): string | undefined {
  return shot.shownOn === undefined || shot.shownOn.platforms.includes(platform)
    ? undefined
    : shot.shownOn.reason;
}

export type Baseline = (typeof SHOT_ROUTES)[number]["baseline"];

export const UNSHOT_ROUTES: readonly UnshotRoute[] = [
  {
    route: "/[kit=kitPage]",
    reason: "the kit surface shoots every part it shows",
  },
];
