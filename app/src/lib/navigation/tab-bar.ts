import { RIPPLE_IN_PART } from "#lib/components/ui/ripple/press-ripple.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

export interface TabBarLook {
  readonly bar: string;
  readonly ground: string;
  readonly row: string;
  readonly glassPill: string;
  readonly cell: string;
  readonly tab: string;
  readonly iconHolder: string;
  readonly currentTab: string;
  readonly otherTab: string;
  readonly tone: string;
  readonly icon: string;
  readonly currentIcon: string;
  readonly name: string;
}

const GROUND = "bg-bar medium:border-e";
const SIDE_ROW = "medium:pbs-lg medium:pbe-2xl";
const CURRENT_NAME = "font-bold text-accent";
const OTHER_NAME = "font-medium text-muted";

const TODAYS_LOOK: TabBarLook = {
  bar: "max-medium:pe-safe-end",
  ground: GROUND,
  row: SIDE_ROW,
  glassPill: "",
  cell: "",
  tab: "",
  iconHolder: "",
  currentTab: CURRENT_NAME,
  otherTab: OTHER_NAME,
  tone: "",
  icon: "",
  currentIcon: "",
  name: "truncate",
};

const NATIVE_TAB =
  "max-medium:flex-1 max-medium:min-inline-none max-medium:justify-center max-medium:text-native-tab-bar-label max-medium:leading-native-tab max-medium:font-native-tab max-medium:tracking-native-tab-bar-label";

const NATIVE_TABS = {
  ground: GROUND,
  cell: "max-medium:flex max-medium:flex-initial max-medium:inline-native-tab-cell",
  currentTab: `${CURRENT_NAME} max-medium:text-native-on-tab-bar-current`,
  otherTab: `${OTHER_NAME} max-medium:text-native-on-tab`,
  icon: "max-medium:block-native-icon max-medium:inline-native-icon",
  currentIcon: "max-medium:text-native-on-tab-pill",
  name: "truncate",
};

export const FLOATING_GLASS =
  "ios:max-medium:rounded-full ios:max-medium:border-0 ios:max-medium:bg-native-tab-bar ios:max-medium:shadow-native-shadow-glass ios:max-medium:backdrop-blur-glass ios:max-medium:backdrop-saturate-160";

export const FLOATING_WIDE_BAR = `${FLOATING_GLASS} max-medium:fixed max-medium:z-tab-bar max-medium:inset-be-floating-gap max-medium:inset-s-page-start max-medium:inset-e-page-end max-medium:py-native-tab-bar-inset max-medium:px-native-tab-bar-inline max-medium:block-native-tab-bar`;

export const FLOATING_BAR = `${FLOATING_WIDE_BAR} max-medium:mx-auto max-medium:inline-auto max-medium:max-inline-fit`;

export const DOCKED_BAR =
  "max-medium:pe-safe-end max-medium:border-bs-0 max-medium:bg-native-tab-bar";

export const DOCKED_ROW =
  "max-medium:p-none max-medium:min-block-native-tab-bar";

const ANDROID_ROW = `${DOCKED_ROW} medium:overflow-y-auto medium:overscroll-contain`;

const TAB_BAR_LOOKS = {
  ios: {
    ...NATIVE_TABS,
    bar: FLOATING_BAR,
    row: `${SIDE_ROW} max-medium:relative max-medium:p-none max-medium:block-full`,
    glassPill: "max-medium:block max-medium:bg-native-tab-pill",
    tab: `${NATIVE_TAB} max-medium:gap-2xs max-medium:rounded-full max-medium:py-none`,
    iconHolder: "max-medium:block-auto max-medium:inline-auto",
    tone: "max-medium:hidden",
  },
  android: {
    ...NATIVE_TABS,
    bar: `${DOCKED_BAR} max-medium:keyboard-shown:hidden medium:max-expanded:rail-fits-names expanded:min-inline-min`,
    row: `${SIDE_ROW} ${ANDROID_ROW}`,
    glassPill: "",
    tab: `${NATIVE_TAB} ${RIPPLE_IN_PART} max-medium:py-native-tab-bar-inset`,
    iconHolder: "",
    tone: "max-medium:bg-native-tab-pill medium:bg-android-tonal",
    name: "truncate medium:room-for-bold-label medium:max-expanded:text-center medium:max-expanded:whitespace-normal",
  },
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: TODAYS_LOOK,
} satisfies Record<Platform, TabBarLook>;

export const COLLAPSED_TAB_BAR_LOOK: TabBarLook = {
  ...TAB_BAR_LOOKS.ios,
  bar: `${FLOATING_GLASS} max-medium:fixed max-medium:z-tab-bar max-medium:inset-be-floating-lift max-medium:inset-s-native-bottom-bar-start max-medium:p-none max-medium:block-native-toolbar-button max-medium:inline-native-toolbar-button`,
  glassPill: "",
  cell: "",
};

/** The rail of an Android tablet held upright, in the colours of the phone's bar. */
const UPRIGHT_RAIL_LOOK: TabBarLook = {
  ...TAB_BAR_LOOKS.android,
  bar: `${TAB_BAR_LOOKS.android.bar} rail-upright`,
  ground: "bg-native-tab-bar",
  row: `${ANDROID_ROW} medium:pbs-rail-top medium:pbe-rail-foot`,
  tab: `${TAB_BAR_LOOKS.android.tab} medium:max-expanded:py-none medium:max-expanded:min-block-rail-item`,
  currentTab: "font-medium text-native-on-tab-bar-current",
  otherTab: "font-medium text-native-on-tab",
  tone: "bg-native-tab-pill",
  icon: "block-native-icon inline-native-icon",
  currentIcon: "text-native-on-tab-pill",
  name: `${TAB_BAR_LOOKS.android.name} tracking-rail-name`,
};

export function tabBarLook(
  platform: Platform,
  isTabletUpright = false,
): TabBarLook {
  return platform === "android" && isTabletUpright
    ? UPRIGHT_RAIL_LOOK
    : TAB_BAR_LOOKS[platform];
}
