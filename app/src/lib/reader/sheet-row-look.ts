export const SHEET_ROW_ICON_SIZE = 20;

export const SHEET_ROW =
  "flex flex-wrap items-center justify-between gap-x-md border-be border-border py-xs min-block-sheet-row ios:border-bs ios:border-be-0 ios:border-native-row-rule ios:px-list-row ios:min-block-sheet-row-ios";

export const SHEET_ROW_LABEL =
  "flex-none text-body tracking-normal max-inline-full ios:text-native-row-title ios:leading-native-row-title ios:font-native-row-title ios:tracking-native-row-title";

export const SHEET_ROW_NOTE =
  "pbs-icon-gap pbe-sm text-detail tracking-normal text-muted ios:-mbs-xs ios:px-list-row ios:pbs-none ios:text-native-group-footer ios:leading-native-group-footer ios:tracking-native-group-footer";

export const SHEET_ROW_HEADING =
  "pbs-lg pbe-sm text-body font-medium tracking-normal text-accent";

/** Draws a row of a sheet in the iPhone's row type until the window is wide enough to dock the sheet beside the page. */
export const IOS_SHEET_LABEL =
  "ios:max-expanded:text-native-row-title ios:max-expanded:leading-native-row-title ios:max-expanded:font-native-row-title ios:max-expanded:tracking-native-row-title";

export const IOS_SHEET_NOTE = "ios:max-expanded:text-native-row-subtitle";

export const SETTING_LABEL = `text-small font-medium ${IOS_SHEET_LABEL}`;
