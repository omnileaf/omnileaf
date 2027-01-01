import type { Platform } from "#lib/ipc/bindings.ts";

export type SheetHeight = "fit" | "medium" | "large";

export type SheetBackdrop = "dimmed" | "clear";

export type SheetGround = "plain" | "grouped";

export const SHEET_DRAG_ZONE = "data-sheet-drag";

export const sheetDragZone = { [SHEET_DRAG_ZONE]: "" } as const;

export const SHEET_DRAG_ZONE_CLASS = "touch-none";

export interface SheetLook {
  readonly scrim: string;
  readonly surface: string;
  readonly handle: string;
  readonly heights: Readonly<Record<SheetHeight, string>>;
  readonly backdrops: Readonly<Record<SheetBackdrop, string>>;
  readonly grounds: Readonly<Record<SheetGround, string>>;
}

/** The ground a sheet's plates stand out from, with the plates' own colour for everything on it. */
export const GROUPED_SHEET_GROUND =
  "bg-native-grouped-sheet [--native-color-group:var(--native-color-sheet-group)] [--native-color-card:var(--native-color-sheet-group)]";

const TODAYS_LOOK: SheetLook = {
  scrim: "",
  surface: "",
  handle: "",
  heights: { fit: "", medium: "", large: "" },
  backdrops: { dimmed: "", clear: "" },
  grounds: { plain: "", grouped: "" },
};

const NATIVE_LOOK: SheetLook = {
  scrim: "max-medium:bg-native-scrim",
  surface:
    "max-medium:rounded-ss-native-sheet max-medium:rounded-se-native-sheet android:max-medium:pbs-native-sheet-handle-area",
  handle:
    "max-medium:mbs-native-sheet-handle-start max-medium:mbe-native-sheet-handle-end max-medium:bg-native-sheet-handle max-medium:block-native-sheet-handle-thickness max-medium:inline-native-sheet-handle android:max-medium:absolute android:max-medium:inset-bs-none android:max-medium:inset-x-none android:max-medium:mx-auto",
  heights: {
    fit: "",
    medium: "max-medium:block-native-sheet-medium",
    large: "max-medium:block-native-sheet-large",
  },
  backdrops: {
    dimmed: "",
    clear: "max-medium:bg-transparent",
  },
  grounds: {
    plain: "max-medium:bg-native-sheet",
    grouped:
      "max-medium:bg-native-grouped-sheet max-medium:[--native-color-group:var(--native-color-sheet-group)] ios:max-medium:[--native-color-card:var(--native-color-sheet-group)]",
  },
};

/** An Android phone held on its side draws the sheet it has upright, as wide as Android lets a sheet be. */
const ANDROID_PHONE_ON_ITS_SIDE_LOOK: SheetLook = {
  scrim: "bg-native-scrim",
  surface:
    "mx-auto rounded-ss-native-sheet rounded-se-native-sheet pbs-native-sheet-handle-area max-inline-android-sheet",
  handle:
    "absolute inset-bs-none inset-x-none mx-auto mbs-native-sheet-handle-start mbe-native-sheet-handle-end bg-native-sheet-handle block-native-sheet-handle-thickness inline-native-sheet-handle",
  heights: {
    fit: "",
    medium: "block-native-sheet-medium",
    large: "block-native-sheet-large",
  },
  backdrops: {
    dimmed: "",
    clear: "bg-transparent",
  },
  grounds: {
    plain: "bg-native-sheet",
    grouped:
      "bg-native-grouped-sheet [--native-color-group:var(--native-color-sheet-group)]",
  },
};

/** An iPad's sheet over the page it sets, as wide as the reader's slider and in the middle of the bottom edge. */
export const IPAD_READER_SHEET_LOOK: SheetLook = {
  scrim: "bg-native-scrim",
  surface:
    "mx-auto rounded-ss-native-sheet rounded-se-native-sheet max-inline-reader-dock",
  handle: "",
  heights: { fit: "", medium: "", large: "" },
  backdrops: { dimmed: "", clear: "bg-transparent" },
  grounds: { plain: "bg-native-sheet", grouped: GROUPED_SHEET_GROUND },
};

const SHEET_LOOKS = {
  ios: NATIVE_LOOK,
  android: NATIVE_LOOK,
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: TODAYS_LOOK,
} satisfies Record<Platform, SheetLook>;

export function sheetLook(
  platform: Platform,
  isPhoneOnItsSide = false,
): SheetLook {
  return isPhoneOnItsSide
    ? ANDROID_PHONE_ON_ITS_SIDE_LOOK
    : SHEET_LOOKS[platform];
}
