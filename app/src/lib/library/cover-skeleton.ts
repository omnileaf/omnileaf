import type { Platform } from "#lib/ipc/bindings.ts";

export interface CoverSkeletonLook {
  readonly grid: string;
  readonly tile: string;
  readonly cover: string;
  readonly caption: string;
  readonly progressRoom: string;
  readonly title: string;
  readonly meta: string;
}

const TODAYS_LOOK: CoverSkeletonLook = {
  grid: "",
  tile: "flex flex-col gap-sm",
  cover: "",
  caption: "flex flex-col gap-sm",
  progressRoom: "",
  title: "block-md inline-4/5",
  meta: "block-sm inline-9/20",
};

const ANDROID_LOOK: CoverSkeletonLook = {
  grid: "max-medium:covers-gap-sm! max-medium:covers-row-gap-lg!",
  tile: "flex flex-col gap-cover-caption medium:gap-sm max-medium:gap-sm",
  cover: "max-medium:rounded-native-cover",
  caption: "flex flex-col",
  progressRoom: "max-medium:pbs-md",
  title:
    "block-md my-xs inline-4/5 max-medium:mbs-2xs max-medium:rounded-full max-medium:block-cover-caption-line max-medium:inline-17/20",
  meta: "block-sm my-xs inline-9/20 medium:mbs-2xs max-medium:rounded-full max-medium:block-md max-medium:inline-1/2",
};

const COVER_SKELETON_LOOKS = {
  android: ANDROID_LOOK,
  ios: TODAYS_LOOK,
  linux: {
    ...TODAYS_LOOK,
    title: "block-cover-caption-line inline-4/5",
    meta: "block-md inline-9/20",
  },
  macos: TODAYS_LOOK,
  windows: TODAYS_LOOK,
} satisfies Record<Platform, CoverSkeletonLook>;

export function coverSkeletonLook(platform: Platform): CoverSkeletonLook {
  return COVER_SKELETON_LOOKS[platform];
}
