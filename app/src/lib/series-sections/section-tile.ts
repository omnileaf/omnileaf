import { SINKS } from "#lib/components/ui/ripple/press-sink.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import {
  ANDROID_PICKED_CAPTION,
  ANDROID_PICKED_COVER,
  ANDROID_PICKED_TILE,
  IOS_SELECT_CIRCLE,
  LINUX_PICKED_COVER,
  PICKED_COVER_RING,
} from "#lib/library/cover-tile.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

export interface SectionTileLook {
  readonly cell: string;
  readonly link: string;
  readonly cover: string;
  readonly progressRow: string;
  readonly caption: string;
  readonly pickedCover: string;
  readonly mark: string;
  readonly markOn: string;
  readonly markOff: string;
  readonly readMark: string;
  readonly readCheckSize: number;
  readonly gap: string;
  readonly gapTile: string;
  readonly title: string;
  readonly meta: string;
  readonly away: string;
  readonly awayTag: string;
}

const READ_MARK_CIRCLE =
  "absolute flex items-center justify-center rounded-full bg-accent text-on-accent block-native-read-mark inline-native-read-mark";

const TILE_LINK = "flex flex-col min-inline-none focus-visible:focus-ring";
const CAPTION = "flex flex-col min-inline-none";
const COVER_BOX = "relative block aspect-cover overflow-hidden bg-chip";
const MISSING_RUN_BOX =
  "flex aspect-cover items-center justify-center border border-dashed text-muted";

const AWAY_COVER =
  "bg-chip/45 has-[>img:not([data-failed])]:bg-transparent *:not-data-read-mark:not-data-[slot=badge]:not-data-[slot=selection-mark]:opacity-45";
const AWAY_TAG = "self-start max-inline-full px-xs";

const SHADCN_TILE: SectionTileLook = {
  cell: "",
  link: `${TILE_LINK} gap-cover-caption rounded-cover`,
  cover: `${COVER_BOX} rounded-cover border border-cover-edge`,
  progressRow: "contents",
  caption: CAPTION,
  pickedCover: PICKED_COVER_RING,
  mark: "",
  markOn: "",
  markOff: "",
  readMark: `${READ_MARK_CIRCLE} inset-e-read-mark-inset inset-bs-read-mark-inset ring-2 ring-background`,
  readCheckSize: 14,
  gap: `${MISSING_RUN_BOX} rounded-cover border-muted`,
  gapTile: "gap-cover-caption",
  title: "truncate text-small font-medium",
  meta: "truncate text-caption text-muted",
  away: "",
  awayTag: "",
};

const IOS_TILE: SectionTileLook = {
  ...SHADCN_TILE,
  link: `${SHADCN_TILE.link} inline-full`,
  progressRow: "flex block-progress-thin",
  pickedCover: IOS_SELECT_CIRCLE.pickedRing,
  mark: IOS_SELECT_CIRCLE.mark,
  markOn: IOS_SELECT_CIRCLE.markOn,
  markOff: IOS_SELECT_CIRCLE.markOff,
  away: AWAY_COVER,
  awayTag: `${AWAY_TAG} whitespace-normal *:data-icon:hidden`,
  meta: "line-clamp-2 text-caption text-muted",
};

const ANDROID_TILE: SectionTileLook = {
  cell: "max-medium:flex max-medium:flex-col max-medium:block-full",
  link: `${TILE_LINK} gap-cover-caption max-medium:gap-sm rounded-native-cover medium:inline-full ${ANDROID_PICKED_TILE} ${SINKS}`,
  cover: `${COVER_BOX} rounded-native-cover`,
  progressRow: "contents max-medium:flex max-medium:block-progress-thin",
  caption: `${CAPTION} max-medium:gap-xs`,
  pickedCover: ANDROID_PICKED_COVER,
  mark: "",
  markOn: "",
  markOff: "",
  readMark: `${READ_MARK_CIRCLE} inset-s-xs inset-bs-xs`,
  readCheckSize: 16,
  gap: `${MISSING_RUN_BOX} rounded-native-cover border-native-gap-edge`,
  gapTile: "gap-cover-caption max-medium:gap-xs",
  title: `truncate text-native-tile-title/native-tile-title font-native-tile-title tracking-native-tile-title ${ANDROID_PICKED_CAPTION}`,
  meta: `truncate text-native-tile-meta/native-tile-meta font-native-tile-meta tracking-native-tile-meta text-muted ${ANDROID_PICKED_CAPTION}`,
  away: AWAY_COVER,
  awayTag: `${AWAY_TAG} medium:rounded-control medium:tracking-normal medium:whitespace-normal`,
};

const LINUX_TILE: SectionTileLook = {
  ...SHADCN_TILE,
  pickedCover: LINUX_PICKED_COVER.ring,
  meta: "line-clamp-2 text-caption text-muted",
  markOn: LINUX_PICKED_COVER.mark,
};

const SECTION_TILE_LOOKS = {
  linux: LINUX_TILE,
  macos: SHADCN_TILE,
  windows: SHADCN_TILE,
  ios: IOS_TILE,
  android: ANDROID_TILE,
} satisfies Record<Platform, SectionTileLook>;

export function sectionTileLook(platform: Platform): SectionTileLook {
  return SECTION_TILE_LOOKS[platform];
}

export interface CoversGrid {
  readonly track: string;
  readonly gap: string;
}

const COVERS_GRID: CoversGrid = {
  track:
    "grid-template-columns: repeat(auto-fill, minmax(calc(var(--spacing-book-cover-min) * var(--shown-text-scale)), 1fr))",
  gap: "gap-x-lg gap-y-cover-row",
};

const ANDROID_PHONE_GRID: CoversGrid = {
  track: "grid-template-columns: repeat(3, minmax(0, 1fr))",
  gap: "gap-x-sm gap-y-lg",
};

export function coversGrid(platform: Platform, width: WidthClass): CoversGrid {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_GRID
    : COVERS_GRID;
}
