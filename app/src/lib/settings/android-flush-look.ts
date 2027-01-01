import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";

export const FLUSH_BLEED = "-mx-page-start -me-page-end";

export const ANDROID_SHEET_INLINE = "px-lg";

export const ANDROID_SHEET_BLEED = "-mx-lg";

export const FLUSH_LIST = `${FLUSH_BLEED} flex flex-col`;

export const ANDROID_LIST_HEADING = `pbs-lg pbe-sm ${FILTER_SETTING_LABEL_TYPE} text-accent`;

export const FLUSH_HEADING = `${ANDROID_LIST_HEADING} px-lg`;

export const FLUSH_STACKED_ROW = `${FLUSH_BLEED} flex flex-col gap-md px-lg py-sm text-body`;

export const FLUSH_LIST_HEADING = `${FLUSH_BLEED} ${FLUSH_HEADING}`;

export const FLUSH_NOTE = `${FLUSH_BLEED} px-lg pbe-sm text-native-row-subtitle text-muted`;

export const ANDROID_LIST_FOOTER =
  "px-lg pbs-sm pbe-lg text-native-row-subtitle text-muted";

export const FLUSH_FOOTER = `${FLUSH_BLEED} ${ANDROID_LIST_FOOTER}`;

export const ANDROID_CHOICE_CARD =
  "flex flex-col overflow-hidden rounded-card border border-border bg-card linux:border-0 linux:shadow-card-rest";
