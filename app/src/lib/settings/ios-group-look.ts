import { GROUP_PLATE } from "#lib/page/plates.ts";

export const IOS_GROUP = "flex flex-col gap-sm";

export const IOS_PLATE = `row-rules flex flex-col overflow-hidden ${GROUP_PLATE}`;

export const IOS_GROUP_HEADING =
  "px-lg text-native-row-title/native-row-title font-native-tile-title tracking-native-row-title wrap-anywhere text-muted";

export const IOS_NOTE = "px-lg text-footnote text-muted";

export const IOS_ROW =
  "ios-grouped:gap-native-row-gap ios-grouped:ps-native-row-start ios-grouped:pe-native-row-end ios-grouped:py-native-row-block ios-grouped:min-block-native-row";

/** Drops a row's control under its words when the longest word needs the room. */
export const IOS_WRAPPING_ROW = "ios-grouped:flex-wrap";

export const IOS_WRAPPING_WORDS =
  "ios-grouped:flex-longest-word ios-grouped:min-inline-none ios-grouped:wrap-break-word";

export const IOS_TWO_LINE_ROW = "ios-grouped:min-block-native-row-two";

export const IOS_PRESSED_ROW = "ios-grouped:active:bg-native-row-pressed";

export const IOS_BARE_ROW = "flex flex-col gap-sm px-lg py-md";
