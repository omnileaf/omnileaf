import { RIPPLE_OVER } from "#lib/components/ui/ripple/press-ripple.ts";
import { SINKS } from "#lib/components/ui/ripple/press-sink.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

import { ACCENT_COVER_RING, ACCENT_TITLE } from "./accent-selection-look.ts";

export interface CoverStackLook {
  readonly room: string;
  readonly farSheet: string;
  readonly nearSheet: string;
  readonly continueAt: string;
}

export interface NotConnectedLook {
  readonly dim: string;
  /** Whether the badges fade on their own, so the cover shows through them. */
  readonly dimsBadgesApart?: boolean;
  /** Whether only the cover fades, its badges and reading bar staying as they are. */
  readonly dimsOnlyCover?: boolean;
  readonly mark: string;
  readonly place: string;
  readonly books: string;
}

export interface CoverContinueLook {
  readonly grid: string;
  readonly compact: string;
  readonly mark: string;
}

export interface CoverTileLook {
  readonly cell: string;
  readonly link: string;
  readonly tags: string;
  readonly hoverCheck: string | undefined;
  readonly hoverCheckBox: string;
  readonly focusRing: string | undefined;
  readonly pickedRing: string;
  readonly menuTargetRing: string;
  readonly pickedTitle: string;
  readonly captionedLink: string;
  readonly title: string;
  readonly compactTitle: string;
  readonly meta: string;
  readonly progressRoom: string;
  readonly coverOnlyLink: string;
  readonly compactProgressRow: string;
  readonly compactBand: string;
  readonly continueDisc: CoverContinueLook;
  readonly grid: string;
  readonly stack: CoverStackLook | null;
  readonly cover: string;
  readonly unread: string;
  readonly badge: string;
  readonly downloaded: string;
  readonly downloadedIcon: string;
  readonly downloadedUnderCount?: string;
  readonly mark: string;
  readonly compactMark: string;
  readonly markOn: string;
  readonly markOff: string;
  readonly tick: string;
  readonly notConnected: NotConnectedLook | undefined;
}

const TODAYS_CONTINUE: CoverContinueLook = {
  grid: "inset-e-sm inset-bs-cover-end",
  compact: "inset-e-sm inset-be-compact-continue-lift",
  mark: "",
};

const ANDROID_PHONE_CONTINUE: CoverContinueLook = {
  grid: `${TODAYS_CONTINUE.grid} max-medium:inset-e-xs max-medium:inset-bs-cover-corner`,
  compact: `${TODAYS_CONTINUE.compact} max-medium:inset-e-xs max-medium:inset-be-auto max-medium:inset-bs-compact-cover-title`,
  mark: "max-medium:ms-none max-medium:block-continue-mark max-medium:inline-continue-mark @max-cover-disc:max-medium:block-continue-mark-small @max-cover-disc:max-medium:inline-continue-mark-small",
};

const MENU_TARGET_RING = "outline-2 outline-offset-2 outline-border";

export const PICKED_COVER_RING =
  "outline-2 outline-offset-2 outline-foreground";

export const LINUX_PICKED_COVER = {
  ring: "outline-2 outline-offset-2 outline-accent",
  mark: "border-accent bg-accent text-on-accent",
} as const;

const NO_RING_IN_FRAMES = `${PICKED_COVER_RING} frames-picks:outline-0`;

const BADGE_PLACEMENT =
  "absolute inset-s-badge-inset inset-bs-badge-inset flex items-center justify-center text-caption medium:inset-s-badge-inset-wide medium:inset-bs-badge-inset-wide large:inset-s-sm large:inset-bs-sm";

const COUNT_BADGE_ON_COVER = `${BADGE_PLACEMENT} ring-1 ring-background forced-colors:outline`;

const BADGE_GEOMETRY = `${COUNT_BADGE_ON_COVER} px-badge-inline min-block-xl min-inline-xl`;

export const ANDROID_PICKED_CAPTION =
  "frames-picks:in-aria-checked:px-sm frames-picks:in-aria-checked:text-native-on-cover-accent";

const ANDROID_TILE_TITLE = `max-medium:text-native-tile-title/native-tile-title! max-medium:font-native-tile-title! max-medium:tracking-native-tile-title! ${ANDROID_PICKED_CAPTION}`;

const ANDROID_COMPACT_TITLE =
  "max-medium:text-native-tab/native-tab max-medium:font-native-tab max-medium:tracking-native-tab";

const ANDROID_GRID =
  "max-medium:covers-gap-sm! max-medium:covers-row-gap-lg! medium:covers-row-gap-lg!";

const ANDROID_TILE_META = `max-medium:mbs-xs max-medium:text-native-tile-meta/native-tile-meta max-medium:font-native-tile-meta max-medium:tracking-native-tile-meta ${ANDROID_PICKED_CAPTION}`;

const ANDROID_PRESS_LAYER = `${RIPPLE_OVER} max-medium:active:after:transition-none max-medium:after:pointer-events-none max-medium:after:absolute max-medium:after:-inset-xs max-medium:after:rounded-native-cover max-medium:after:transition-control max-medium:not-data-press-ended:active:after:bg-native-row-pressed max-medium:aria-checked:after:inset-x-none max-medium:aria-checked:after:inset-bs-[var(--picked-room,0px)] max-medium:aria-checked:after:inset-be-[var(--picked-below,0px)] max-medium:aria-checked:after:rounded-native-picked-tile`;

const ANDROID_FRAME_ON_COVER = "max-medium:[--picked-below:var(--spacing-2xs)]";

export const ANDROID_LANGUAGE_TAG =
  "max-medium:inline-flex max-medium:items-center max-medium:rounded-native-cover max-medium:px-xs max-medium:py-none max-medium:text-native-count-badge/native-count-badge max-medium:font-medium max-medium:tracking-native-count-badge max-medium:min-block-native-cover-badge";

const ANDROID_COVER_LANGUAGE_TAG = `${ANDROID_LANGUAGE_TAG} max-medium:bg-background max-medium:text-foreground`;

const NATIVE_COUNT_BADGE = `${BADGE_GEOMETRY} max-medium:rounded-full max-medium:min-block-native-cover-badge max-medium:min-inline-native-cover-badge`;

const ANDROID_COUNT_BADGE = `${NATIVE_COUNT_BADGE} max-medium:z-over-ripple max-medium:block-native-cover-badge max-medium:inset-s-xs max-medium:inset-bs-xs max-medium:px-xs max-medium:text-native-cover-count/native-count-badge max-medium:tracking-native-cover-count`;

const LINUX_BADGE =
  "absolute inset-s-read-mark-inset inset-bs-read-mark-inset flex items-center justify-center px-badge-inline text-caption ring-1 ring-background min-block-xl min-inline-xl forced-colors:outline";

const LINUX_TAGS =
  "linux:medium:inset-e-read-mark-inset linux:medium:inset-bs-read-mark-inset linux:large:inset-e-read-mark-inset linux:large:inset-bs-read-mark-inset linux:gap-xs";

const LINUX_LANGUAGE_BADGE =
  "flex items-center justify-center rounded-full bg-chip text-caption font-medium text-on-chip min-block-xl min-inline-xl medium:px-badge-inline medium:py-none";

const SHEET =
  "absolute rounded-t-cover border border-b-0 border-cover-edge block-cover-sheet";

const LINUX_STACK: CoverStackLook = {
  room: "pbs-cover-stack-room",
  farSheet: `${SHEET} inset-x-cover-sheet-far inset-bs-none`,
  nearSheet: `${SHEET} inset-x-cover-sheet-near inset-bs-cover-sheet-near-top`,
  continueAt: "inset-e-sm inset-bs-stacked-cover-end",
};

const PHONE_STACK: CoverStackLook = {
  room: "pbs-cover-stack-room-phone",
  farSheet: `${SHEET} inset-x-cover-sheet-far-phone inset-bs-none`,
  nearSheet: `${SHEET} inset-x-cover-sheet-near-phone inset-bs-cover-sheet-near-top-phone`,
  continueAt: "inset-e-sm inset-bs-phone-stacked-cover-end",
};

const ANDROID_SHEET =
  "max-medium:in-aria-checked:hidden max-medium:rounded-t-native-cover max-medium:not-forced-colors:border-0";

const ANDROID_PHONE_STACK: CoverStackLook = {
  ...PHONE_STACK,
  farSheet: `${PHONE_STACK.farSheet} ${ANDROID_SHEET}`,
  nearSheet: `${PHONE_STACK.nearSheet} ${ANDROID_SHEET}`,
  room: `${PHONE_STACK.room} max-medium:[--picked-room:var(--spacing-cover-stack-room-phone)]`,
  continueAt: `${PHONE_STACK.continueAt} max-medium:inset-e-xs max-medium:inset-bs-phone-stacked-cover-corner`,
};

const TODAYS_LOOK: CoverTileLook = {
  cell: "",
  link: "",
  tags: "",
  hoverCheck: undefined,
  hoverCheckBox: "",
  focusRing: undefined,
  pickedRing: PICKED_COVER_RING,
  menuTargetRing: MENU_TARGET_RING,
  pickedTitle: "",
  captionedLink: "",
  title: "",
  compactTitle: "",
  meta: "",
  progressRoom: "",
  coverOnlyLink: "",
  compactProgressRow: "",
  compactBand: "",
  continueDisc: TODAYS_CONTINUE,
  grid: "",
  stack: null,
  cover: "",
  unread: BADGE_GEOMETRY,
  badge: "",
  downloaded: "",
  downloadedIcon: "",
  mark: "",
  compactMark: "",
  markOn: "",
  markOff: "",
  tick: "",
  notConnected: undefined,
};

const NATIVE_BADGE =
  "max-medium:rounded-full max-medium:bg-native-cover-badge max-medium:text-native-on-cover-badge";

const NATIVE_SELECT_SIZE =
  "rounded-native-select block-native-select inline-native-select";

const NATIVE_TILE = {
  cell: "",
  link: "",
  tags: "",
  hoverCheck: undefined,
  hoverCheckBox: "",
  focusRing: undefined,
  tick: "",
  pickedRing: PICKED_COVER_RING,
  menuTargetRing: MENU_TARGET_RING,
  pickedTitle: "",
  captionedLink: "",
  title: "",
  compactTitle: "",
  meta: "",
  progressRoom: "",
  coverOnlyLink: "",
  compactProgressRow: "",
  compactBand: "",
  continueDisc: TODAYS_CONTINUE,
  grid: "",
  stack: null,
  cover: "max-medium:rounded-native-cover",
  mark: "",
  compactMark: "",
  markOn: "",
  markOff: "",
  notConnected: undefined,
};

const ANDROID_COVER = `${NATIVE_TILE.cover} max-medium:border-0 max-medium:has-[>[data-slot=cover-dim]>img:not([data-failed])]:bg-background`;

export const ANDROID_PICKED_COVER = `${NO_RING_IN_FRAMES} frames-picks:bg-chip/76 frames-picks:has-[>img:not([data-failed])]:bg-transparent frames-picks:[&>img]:bg-chip frames-picks:[&>img[data-failed]]:invisible frames-picks:*:not-data-[slot=badge]:not-data-[slot=stand-in]:opacity-76 frames-picks:mx-2xs frames-picks:mbs-2xs`;

const ANDROID_PICKED_PROGRESS =
  "frames-picks:aria-checked:[--native-color-progress-fill:var(--native-color-on-cover-accent)] frames-picks:aria-checked:[--native-color-progress-rest:color-mix(in_oklab,var(--native-color-on-cover-accent)_30%,transparent)]";

export const ANDROID_PICKED_TILE = `${ANDROID_PICKED_PROGRESS} frames-picks:relative frames-picks:isolate frames-picks:aria-checked:grow frames-picks:aria-checked:pbe-xs frames-picks:aria-checked:before:absolute frames-picks:aria-checked:before:inset-x-none frames-picks:aria-checked:before:inset-bs-[var(--picked-room,0px)] frames-picks:aria-checked:before:inset-be-[var(--picked-below,0px)] frames-picks:aria-checked:before:z-behind frames-picks:aria-checked:before:rounded-native-picked-tile frames-picks:aria-checked:before:bg-native-cover-accent`;

const NATIVE_DOWNLOADED =
  "max-medium:block-native-downloaded-mark max-medium:inline-native-downloaded-mark";

/** A phone has no room for the mark, though an upright tablet in the phone's form does; below the cover's narrowest width for a full disc the tags have no room side by side, so the mark moves to the count's corner. */
const ANDROID_DOWNLOADED =
  "max-medium:hidden min-medium:flex max-medium:block-android-downloaded-mark max-medium:inline-android-downloaded-mark @max-cover-disc:max-medium:absolute @max-cover-disc:max-medium:inset-s-none @max-cover-disc:max-medium:inset-bs-none";

const IOS_BADGE_SHAPE =
  "max-medium:flex max-medium:items-center max-medium:py-none max-medium:min-block-native-cover-badge max-medium:min-inline-native-cover-badge";

const IOS_BADGE = `${NATIVE_BADGE} ${IOS_BADGE_SHAPE} max-medium:backdrop-blur-ios`;

const IPAD_BADGE =
  "medium:rounded-full medium:bg-native-cover-badge medium:text-native-on-cover-badge medium:backdrop-blur-ios";

const IPAD_LANGUAGE_TAG = `${IPAD_BADGE} medium:flex medium:items-center medium:py-none medium:min-block-native-cover-badge`;

const IOS_TILE_TITLE =
  "max-medium:text-footnote! max-medium:font-native-tile-title!";

const IOS_COUNT_BADGE = `${NATIVE_COUNT_BADGE} max-medium:flex max-medium:items-center max-medium:py-none max-medium:font-native-bar-badge max-medium:tabular-nums`;

const IOS_SELECT_STYLE = `${NATIVE_SELECT_SIZE} border-0 inset-ring-(length:--native-spacing-select-edge) inset-ring-native-select-ring shadow-native-shadow-glass backdrop-blur-native-glass`;

export const IOS_SELECT_CIRCLE = {
  pickedRing: "outline-0",
  mark: `${IOS_SELECT_STYLE} inset-bs-auto inset-be-badge-inset inset-e-badge-inset`,
  compactMark: IOS_SELECT_STYLE,
  markOn: "bg-native-cover-accent text-native-on-cover-accent",
  markOff: "bg-native-scrim",
};

const WINDOWS_TILE_BOX =
  "before:absolute before:z-behind before:-inset-native-tile-lift before:rounded-native-tile before:border-(length:--native-spacing-tile-edge) before:border-transparent before:forced-color-adjust-none before:transition-control";

const WINDOWS_CHECK_BOX =
  "rounded-native-tile-check border block-native-tile-check inline-native-tile-check";

const WINDOWS_MARK = `inset-e-native-tile-mark-inset inset-bs-native-tile-mark-inset ${WINDOWS_CHECK_BOX}`;

const WINDOWS_TILE: CoverTileLook = {
  ...TODAYS_LOOK,
  cell: "group/tile",
  tags: "transition-control group-focus-within/tile:opacity-0 group-hover/tile:opacity-0",
  hoverCheck:
    "inset-e-native-tile-hit-corner inset-bs-native-tile-hit-corner block-native-tile-check-target inline-native-tile-check-target",
  hoverCheckBox: WINDOWS_CHECK_BOX,
  link: `relative isolate ${WINDOWS_TILE_BOX} hover:before:bg-native-tile-hover active:before:bg-native-tile-pressed aria-checked:before:border-native-button-primary`,
  focusRing:
    "focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:outline-offset-1 focus-visible:before:outline-native-focus-ring focus-visible:before:ring-1 focus-visible:before:ring-native-focus-ring-inner",
  pickedRing: "",
  unread: `${COUNT_BADGE_ON_COVER} rounded-full px-xs min-block-native-tile-badge min-inline-native-tile-badge`,
  downloaded: "block-native-tile-badge inline-native-tile-badge",
  mark: WINDOWS_MARK,
  compactMark: WINDOWS_MARK,
  markOn:
    "border-native-button-primary bg-native-button-primary text-native-on-button-primary",
  markOff: "border-native-tile-check-edge bg-native-tile-check-fill",
  tick: "block-native-tile-check-glyph inline-native-tile-check-glyph",
};

const MACOS_TILE: CoverTileLook = {
  ...TODAYS_LOOK,
  stack: LINUX_STACK,
  menuTargetRing: ACCENT_COVER_RING,
  pickedRing:
    "outline-(length:--native-spacing-tile-picked) outline-native-tile-picked outline-offset-0",
  pickedTitle: ACCENT_TITLE,
};

const ANDROID_NOT_CONNECTED: NotConnectedLook = {
  dim: "opacity-38",
  dimsBadgesApart: true,
  mark: "inline-flex items-center gap-2xs rounded-android-xs bg-card px-xs py-2xs text-caption whitespace-nowrap text-foreground max-medium:text-native-count-badge/native-count-badge max-medium:font-medium max-medium:tracking-native-count-badge",
  place: "absolute inset-s-xs inset-be-xs max-inline-full",
  books: "",
};

const IOS_NOT_CONNECTED: NotConnectedLook = {
  dim: "opacity-45",
  mark: "inline-flex items-center justify-center gap-2xs rounded-full bg-native-bar-badge px-xs text-caption font-semibold whitespace-nowrap text-foreground shadow-native-shadow-glass backdrop-blur-native-glass min-block-[1.25rem] max-medium:flex-wrap max-medium:content-center max-medium:gap-y-none max-medium:bg-native-cover-badge max-medium:py-2xs max-medium:text-cover-mark max-medium:whitespace-normal max-medium:text-native-on-cover-badge",
  place:
    "absolute inset-s-xs inset-be-read-mark-inset max-inline-full max-medium:max-inline-[calc(100%-2*var(--spacing-xs))]",
  books: "text-danger",
};

const MACOS_NOT_CONNECTED: NotConnectedLook = {
  dim: "opacity-45 grayscale",
  mark: "inline-flex items-center justify-center gap-xs rounded-native-button bg-native-button-secondary px-xs text-caption whitespace-nowrap text-native-on-button-secondary min-block-[1.25rem]",
  place: "absolute inset-s-read-mark-inset inset-be-sm max-inline-full",
  books: "text-danger",
};

const LINUX_NOT_CONNECTED: NotConnectedLook = {
  dim: "opacity-45",
  dimsOnlyCover: true,
  mark: "inline-flex items-center gap-xs rounded-full bg-background px-sm py-2xs text-caption font-semibold whitespace-nowrap text-foreground",
  place:
    "absolute inset-s-read-mark-inset inset-e-read-mark-inset inset-be-read-mark-inset",
  books: "",
};

const WINDOWS_NOT_CONNECTED: NotConnectedLook = {
  dim: "opacity-45",
  mark: "inline-flex items-center justify-center gap-xs rounded-control border border-border bg-card px-xs text-caption whitespace-nowrap text-foreground min-block-[1.25rem]",
  place: "absolute inset-s-read-mark-inset inset-be-sm max-inline-full",
  books: "text-danger",
};

const COVER_TILE_LOOKS = {
  ios: {
    ...NATIVE_TILE,
    ...IOS_SELECT_CIRCLE,
    progressRoom: "max-medium:block medium:block",
    compactProgressRow: "max-medium:block",
    title: IOS_TILE_TITLE,
    stack: PHONE_STACK,
    unread: IOS_COUNT_BADGE,
    badge: `${IOS_BADGE} ${IPAD_LANGUAGE_TAG}`,
    notConnected: IOS_NOT_CONNECTED,
    downloaded: `${NATIVE_BADGE} ${NATIVE_DOWNLOADED} max-medium:backdrop-blur-ios ${IPAD_BADGE} medium:block-native-downloaded-mark medium:inline-native-downloaded-mark`,
    downloadedIcon: "",
  },
  android: {
    ...NATIVE_TILE,
    cover: ANDROID_COVER,
    cell: "max-medium:flex max-medium:flex-col max-medium:block-full",
    link: `max-medium:flex max-medium:flex-col ${ANDROID_PICKED_TILE} ${ANDROID_PRESS_LAYER} ${SINKS}`,
    captionedLink: "max-medium:gap-sm",
    tags: "max-medium:z-over-ripple max-medium:gap-xs max-medium:inset-e-xs max-medium:inset-bs-xs @max-cover-disc:max-medium:inset-s-xs @max-cover-disc:max-medium:justify-end",
    progressRoom: "max-medium:block",
    coverOnlyLink: ANDROID_FRAME_ON_COVER,
    compactProgressRow: "max-medium:block",
    compactBand:
      "max-medium:bg-linear-to-b/srgb max-medium:from-transparent max-medium:from-0% max-medium:to-native-cover-shade max-medium:to-40% max-medium:px-sm max-medium:pbs-xl",
    continueDisc: ANDROID_PHONE_CONTINUE,
    pickedRing: ANDROID_PICKED_COVER,
    title: ANDROID_TILE_TITLE,
    compactTitle: ANDROID_COMPACT_TITLE,
    stack: ANDROID_PHONE_STACK,
    meta: ANDROID_TILE_META,
    grid: ANDROID_GRID,
    notConnected: ANDROID_NOT_CONNECTED,
    unread: ANDROID_COUNT_BADGE,
    badge: ANDROID_COVER_LANGUAGE_TAG,
    downloaded: ANDROID_DOWNLOADED,
    downloadedIcon:
      "max-medium:block-android-downloaded-icon max-medium:inline-android-downloaded-icon",
    downloadedUnderCount:
      "@max-cover-disc:max-medium:inset-bs-[calc(var(--spacing-native-cover-badge)+var(--spacing-xs))]",
  },
  linux: {
    ...TODAYS_LOOK,
    pickedRing: LINUX_PICKED_COVER.ring,
    markOn: LINUX_PICKED_COVER.mark,
    stack: LINUX_STACK,
    unread: LINUX_BADGE,
    tags: LINUX_TAGS,
    badge: LINUX_LANGUAGE_BADGE,
    downloaded: "bg-foreground text-background block-xl inline-xl",
    notConnected: LINUX_NOT_CONNECTED,
  },
  macos: { ...MACOS_TILE, notConnected: MACOS_NOT_CONNECTED },
  windows: { ...WINDOWS_TILE, notConnected: WINDOWS_NOT_CONNECTED },
} satisfies Record<Platform, CoverTileLook>;

export function coverTileLook(platform: Platform): CoverTileLook {
  return COVER_TILE_LOOKS[platform];
}
