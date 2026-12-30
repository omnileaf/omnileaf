import type { Platform } from "#lib/ipc/bindings.ts";

/** Asks for the device's own height, as the keyboard shortens the window of a tablet that has room for the picture. */
export const FIRST_LAUNCH_PICTURE_QUERY =
  "(min-width: 840px) and (min-device-height: 600px)";

export interface FirstLaunchPageLook {
  readonly page: string;
  readonly step: string;
  readonly main: string;
  readonly hasPicture: boolean;
}

const SETUP_LOOK: FirstLaunchPageLook = {
  page: "block-dvh",
  step: "",
  main: "min-block-none",
  hasPicture: false,
};

const PANE_LOOK: FirstLaunchPageLook = {
  page: "min-block-dvh",
  step: "",
  main: "pbs-safe-top",
  hasPicture: true,
};

const CARD_LOOK: FirstLaunchPageLook = {
  page: "justify-center min-block-dvh expanded:items-start expanded:bg-backdrop expanded:p-2xl ios:bg-ios-grouped",
  step: "max-inline-first-launch-card expanded:flex-none expanded:rounded-sheet expanded:border expanded:border-border expanded:bg-background expanded:shadow-card expanded:inline-first-launch-card",
  main: "pbs-safe-top expanded:pbs-none",
  hasPicture: false,
};

const FIRST_LAUNCH_PAGE_LOOKS = {
  android: PANE_LOOK,
  ios: CARD_LOOK,
  linux: CARD_LOOK,
  macos: CARD_LOOK,
  windows: SETUP_LOOK,
} satisfies Record<Platform, FirstLaunchPageLook>;

export function firstLaunchPageLook(platform: Platform): FirstLaunchPageLook {
  return FIRST_LAUNCH_PAGE_LOOKS[platform];
}
