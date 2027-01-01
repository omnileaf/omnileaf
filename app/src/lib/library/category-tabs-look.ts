import type { ButtonVariant } from "#lib/components/ui/button/looks.ts";
import { ITEM_LOOKS, ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
import {
  ANDROID_TAB_RULE,
  WINDOWS_SELECTOR_BAR_LOOK,
} from "#lib/components/ui/tabs/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { LINUX_SEGMENTS } from "#lib/page/linux-segments.ts";
import { isPhone } from "#lib/page/platform.ts";
import { GROUP_PLATE } from "#lib/page/plates.ts";

export interface CategorySheetLook {
  readonly isBarred: boolean;
  readonly ground: "plain" | "grouped";
  readonly height: "fit" | "large";
  readonly check: string;
  readonly header: string;
  readonly hasBadge: boolean;
  readonly title: string;
  readonly list: string;
  readonly option: string;
  readonly foot: string;
  readonly footButton: string;
  readonly newVariant: ButtonVariant | undefined;
  readonly newRow: string | undefined;
}

export type ChosenTabFollow = "centre" | "into-view";

export interface CategoryTabsLook {
  readonly usesMaterialIcons: boolean;
  readonly followsChosen: ChosenTabFollow;
  readonly row: string;
  readonly strip: string;
  readonly tab: string;
  readonly chosenTab: string;
  readonly otherTab: string;
  readonly arrow: string;
  readonly arrowFace: string;
  /** Whether the menu of the tabs that don't fit opens from a round chevron instead of its name. */
  readonly hasRoundMore: boolean;
  readonly sheet: CategorySheetLook;
}

const SHARED_SHEET: CategorySheetLook = {
  isBarred: false,
  ground: "plain",
  height: "fit",
  check: "",
  header: "flex items-center gap-md px-sheet-inline pbs-sheet-gap",
  hasBadge: true,
  title: "text-title font-bold",
  list: "flex flex-col overflow-auto pbs-sm min-block-none px-sm",
  option:
    "flex items-center gap-md rounded-control px-md text-start text-body transition-control min-block-touch-target hover:bg-hover active:bg-pressed",
  foot: "flex gap-sm px-sheet-inline pbs-md pbe-sheet-bottom",
  footButton: "",
  newVariant: undefined,
  newRow: undefined,
};

const SHARED_LOOK: CategoryTabsLook = {
  usesMaterialIcons: false,
  followsChosen: "centre",
  strip: "",
  row: "-ms-gutter -me-page-end flex items-center gap-xs border-be border-border ps-gutter pe-page-end max-medium:-ms-page-start max-medium:ps-page-start desktop:expanded:ps-xl in-toolbar:ps-lg",
  tab: `relative shrink-0 px-md text-small whitespace-nowrap transition-control min-block-touch-target after:absolute after:inset-x-sm after:inset-be-none after:rounded-full after:block-2xs expanded:min-block-pointer-button touch:touch-target-across ${ROW_FOCUS_RING}`,
  chosenTab: "font-semibold text-foreground after:bg-foreground",
  otherTab: "font-medium text-muted hover:text-foreground",
  arrow:
    "shrink-0 block-touch-target inline-touch-target hover:bg-hover active:bg-pressed",
  arrowFace: "",
  hasRoundMore: false,
  sheet: SHARED_SHEET,
};

const WINDOWS_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  row: "-ms-gutter -me-page-end flex items-center gap-xs ps-gutter pe-page-end max-medium:-ms-page-start max-medium:ps-page-start in-toolbar:ps-lg",
  tab: WINDOWS_SELECTOR_BAR_LOOK.trigger,
  chosenTab: "",
  otherTab: "",
};

const SHARED_PHONE_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  sheet: {
    ...SHARED_SHEET,
    list: "flex flex-col overflow-auto pbs-sm min-block-none row-rules",
    option: ITEM_LOOKS.row,
  },
};

const ANDROID_PHONE_ROW = `-ms-page-start -me-page-end flex items-center ${ANDROID_TAB_RULE}`;

export const TAB_ROW_ROOM = `${ANDROID_PHONE_ROW} block-touch-target`;

const ANDROID_PHONE_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  usesMaterialIcons: true,
  followsChosen: "into-view",
  strip: "",
  row: ANDROID_PHONE_ROW,
  tab: `relative shrink-0 px-lg text-native-tab-label/native-tab-label font-native-tab-label tracking-native-tab-label whitespace-nowrap transition-control min-inline-native-tab-min min-block-touch-target active:bg-native-row-pressed ${ROW_FOCUS_RING}`,
  chosenTab:
    "text-native-on-tab-current after:absolute after:inset-x-lg after:inset-be-none after:rounded-ss-native-tab-indicator after:rounded-se-native-tab-indicator after:bg-native-tab-indicator after:block-native-tab-indicator",
  otherTab: "text-native-on-tab",
  arrow:
    "group/arrow shrink-0 text-native-on-tab block-touch-target inline-touch-target",
  arrowFace:
    "flex items-center justify-center rounded-full block-native-button inline-native-button group-active/arrow:bg-native-row-pressed",
  sheet: {
    ...SHARED_SHEET,
    header: "flex flex-col px-lg pbe-sm",
    hasBadge: false,
    title:
      "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title text-balance wrap-anywhere",
    list: "flex flex-col overflow-auto pbe-sm min-block-none row-rules",
    option: `${ITEM_LOOKS.row} aria-checked:bg-native-row-current aria-checked:text-native-on-row-current`,
    check: "flex",
    foot: "flex flex-wrap gap-sm px-lg pbs-md pbe-native-sheet-foot-bottom",
    footButton:
      "basis-[calc(50%-var(--spacing-sm)/2)] whitespace-nowrap min-inline-max",
    newVariant: "secondary",
  },
};

const ANDROID_WIDE_LOOK: CategoryTabsLook = {
  ...ANDROID_PHONE_LOOK,
  row: `-ms-gutter -me-page-end flex items-center ps-lg pe-[calc(var(--spacing-page-end)-var(--spacing-xs))] ${ANDROID_TAB_RULE}`,
};

const IOS_CAPSULE =
  "text-native-button/native-button font-native-button tracking-native-button";

const IOS_PHONE_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  usesMaterialIcons: false,
  followsChosen: "centre",
  strip: "gap-sm",
  row: "-ms-page-start -me-page-end flex items-center gap-sm ps-page-start pe-series-bar-end pbs-sm pbe-sm",
  tab: `relative shrink-0 rounded-full px-md whitespace-nowrap transition-control min-block-native-segment touch:touch-target-around ${IOS_CAPSULE} ${ROW_FOCUS_RING}`,
  chosenTab: "bg-native-accent-soft font-semibold text-foreground",
  otherTab: "bg-native-button-outline text-foreground",
  arrow:
    "flex shrink-0 items-center justify-center text-foreground block-touch-target inline-touch-target",
  arrowFace:
    "flex items-center justify-center rounded-full bg-native-button-outline block-native-segment inline-native-segment",
  sheet: {
    ...SHARED_SHEET,
    newRow: `mbs-sm flex items-center gap-native-row-gap px-lg text-start text-native-row-title/native-row-title tracking-native-row-title text-native-on-button-plain transition-control inline-full min-block-native-row active:bg-native-row-pressed ${ROW_FOCUS_RING} ${GROUP_PLATE}`,
    isBarred: true,
    ground: "grouped",
    height: "large",
    check: "text-accent",
    header: "",
    list: `mx-lg flex flex-col divide-y divide-ios-separator overflow-hidden ${GROUP_PLATE}`,
    option:
      "flex items-center gap-md px-lg text-start text-native-row-title/native-row-title tracking-native-row-title transition-control min-block-native-row active:bg-native-row-pressed",
    foot: "px-lg pbs-lg pbe-sheet-bottom",
  },
};

const IPAD_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  strip: IOS_PHONE_LOOK.strip,
  row: "-ms-gutter -me-page-end flex items-center gap-sm ps-gutter pe-page-end pbs-sm pbe-sm",
  tab: IOS_PHONE_LOOK.tab,
  chosenTab: IOS_PHONE_LOOK.chosenTab,
  otherTab: IOS_PHONE_LOOK.otherTab,
  arrow: IOS_PHONE_LOOK.arrow,
  arrowFace: IOS_PHONE_LOOK.arrowFace,
  hasRoundMore: true,
};

const LINUX_LOOK: CategoryTabsLook = {
  ...SHARED_LOOK,
  row: "flex items-center gap-sm py-md",
  strip: `grow-0 basis-auto ${LINUX_SEGMENTS.track}`,
  tab: `room-for-semibold-label shrink-0 items-center justify-center whitespace-nowrap transition-control ${LINUX_SEGMENTS.segment} ${ROW_FOCUS_RING}`,
  chosenTab: LINUX_SEGMENTS.chosen,
  otherTab: LINUX_SEGMENTS.idle,
};

const WIDE_LOOKS: Partial<Record<Platform, CategoryTabsLook>> = {
  android: ANDROID_WIDE_LOOK,
  ios: IPAD_LOOK,
  linux: LINUX_LOOK,
  windows: WINDOWS_LOOK,
};

const PHONE_LOOKS: Partial<Record<Platform, CategoryTabsLook>> = {
  android: ANDROID_PHONE_LOOK,
  ios: IOS_PHONE_LOOK,
};

export function categoryTabsLook(
  platform: Platform,
  width: WidthClass,
): CategoryTabsLook {
  if (!isPhone(platform, width)) {
    return WIDE_LOOKS[platform] ?? SHARED_LOOK;
  }
  return PHONE_LOOKS[platform] ?? SHARED_PHONE_LOOK;
}
