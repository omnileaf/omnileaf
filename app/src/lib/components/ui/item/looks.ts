import { RIPPLE_ROW } from "../ripple/press-ripple.ts";

export const ROW_TITLE_TYPE =
  "text-native-row-title/native-row-title font-native-row-title tracking-native-row-title";

export const ROW_SUBTITLE_TYPE =
  "text-native-row-subtitle leading-native-row-subtitle tracking-native-row-subtitle";

export const ROW_SUBTITLE_MUTED_TYPE = `${ROW_SUBTITLE_TYPE} text-muted`;

/** Lays the iPhone and iPad's row type over a row that keeps its own type on every other platform. */
export const IOS_ROW_TITLE_TYPE =
  "ios:text-native-row-title ios:leading-native-row-title ios:font-native-row-title ios:tracking-native-row-title";

export const IOS_ROW_SUBTITLE_TYPE = "ios:text-native-row-subtitle";

const IOS_GROUPED_ROW =
  "ios-grouped:gap-native-row-gap ios-grouped:ps-native-row-start ios-grouped:pe-native-row-end ios-grouped:py-native-row-block ios-grouped:min-block-native-row ios-grouped:has-data-[slot=item-description]:min-block-native-row-two ios-grouped:active:bg-native-row-pressed";

const ABOUT_ROW = `flex inline-full items-center px-list-row text-start transition-control hover:bg-hover active:bg-pressed ${RIPPLE_ROW}`;

export const ROW_FOCUS_RING =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

/** Fills an Android row that is picked, or whose content stands beside its list. */
export const ANDROID_PICKED_ROW =
  "data-picked:bg-native-row-current data-picked:text-native-on-row-current data-picked:[--secondary-text:var(--native-color-on-row-current)]";

const ROW = [
  RIPPLE_ROW,
  "flex inline-full items-center gap-native-row-gap text-start transition-control not-aria-disabled:hover:bg-hover not-aria-disabled:active:bg-native-row-selected data-picked:bg-native-row-selected py-native-row-block ps-native-row-start pe-native-row-end min-block-native-row has-data-[slot=item-description]:min-block-native-row-two",
  "**:data-[slot=item-title]:text-native-row-title **:data-[slot=item-title]:leading-native-row-title **:data-[slot=item-title]:font-native-row-title **:data-[slot=item-title]:tracking-native-row-title",
  "**:data-[slot=item-description]:text-native-row-subtitle **:data-[slot=item-description]:leading-native-row-subtitle **:data-[slot=item-description]:tracking-native-row-subtitle",
  "not-aria-disabled:active:[--secondary-text:var(--native-color-on-row-selected-muted)] data-picked:[--secondary-text:var(--native-color-on-row-selected-muted)]",
].join(" ");

const PRESS_STATES = /(?:^|:)(?:hover|active):|^data-picked:|^ripple$/;

const STATIC_ROW = ROW.split(" ")
  .filter((name) => !PRESS_STATES.test(name))
  .join(" ");

export const ITEM_LOOKS = {
  row: ROW,
  "row-static": STATIC_ROW,
  folder:
    "flex items-center gap-md py-sm ps-md pe-sm min-block-row expanded:min-block-row-compact",
  "settings-section": `flex items-center gap-list-row py-sm ps-list-row pe-md transition-control min-block-4xl hover:bg-hover active:bg-pressed android:gap-lg android:px-lg android:min-block-settings-entry ios:gap-md ios:py-xs ios:ps-lg ios:pe-md ios:min-block-settings-row desktop:gap-md ${RIPPLE_ROW}`,
  "about-phone": `${ABOUT_ROW} gap-list-row py-sm min-block-4xl ${IOS_GROUPED_ROW}`,
  "about-pane": `${ABOUT_ROW} gap-md py-xs min-block-phone-row linux:py-md linux:min-block-settings-row ${IOS_GROUPED_ROW}`,
  "about-version":
    "flex flex-wrap items-center gap-md py-sm ps-list-row pe-sm min-block-4xl linux:py-md ios-grouped:gap-x-native-row-gap ios-grouped:ps-native-row-start ios-grouped:min-block-native-row-two",
  "history-phone": `flex flex-1 items-center gap-md ps-md pe-xs transition-control min-inline-none min-block-history-row hover:bg-hover active:bg-pressed desktop:large:hidden ${RIPPLE_ROW}`,
  "reader-sheet-action":
    "flex items-center gap-md rounded-control px-md text-body font-medium min-block-touch-target ios:font-regular not-aria-disabled:hover:bg-hover",
  "reader-jump-row":
    "flex flex-col gap-2xs border-s-2 border-transparent px-md py-sm transition-control hover:bg-hover active:bg-pressed expanded:rounded-shadcn-control linux:expanded:rounded-control",
  "history-desktop":
    "hidden flex-1 items-center gap-lg min-inline-none min-block-history-row-wide desktop:large:flex",
} satisfies Record<string, string>;

export type ItemLook = keyof typeof ITEM_LOOKS;
