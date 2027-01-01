export const GROUP_PLATE =
  "grouped:rounded-native-group grouped:border-transparent grouped:bg-native-group";

export const PLATED_LIST = `divide-y divide-border overflow-hidden border border-border bg-card linux:border-0 linux:shadow-card-rest ${GROUP_PLATE} ios-grouped:row-rules ios-grouped:divide-y-0 ios-grouped:border-0`;

/** Turns a list or a card a desktop draws in a thin line into an iPad's plate. */
export const IPAD_PLATE =
  "ios-grouped:divide-ios-separator ios-grouped:rounded-native-group ios-grouped:border-transparent ios-grouped:bg-native-group";

/** The box an iPad opens over a page: grey, with the plates lifted from it in both themes. */
export const IPAD_SHEET =
  "inset-none m-auto flex flex-col overflow-hidden rounded-native-sheet bg-native-grouped-sheet text-foreground fade-motion shadow-dialog max-inline-dialog-limit [--native-color-card:var(--native-color-sheet-group)] [--native-color-group:var(--native-color-sheet-group)]";

export const CARD_PLATE =
  "grouped:rounded-native-card grouped:border-transparent grouped:bg-native-card ios-grouped:shadow-none";

/** Runs a page's own grey ground on to the bottom of the window on iPhone and iPad. */
export const IOS_GROUND_TO_THE_END =
  "ios:max-medium:-mbe-floating-clearance ios:max-medium:pbe-floating-clearance ios:medium:-mbe-page-bottom ios:medium:pbe-page-bottom";

/** The grey ground of a page that has the whole window to itself. */
export const PAGE_GROUND = `ios:relative ios:isolate ios:-me-page-end ios:-mbs-page-top ios:flex ios:flex-1 ios:flex-col ios:pe-page-end ios:pbs-page-top ios:max-medium:-ms-page-start ios:max-medium:ps-page-start ios:medium:-ms-gutter ios:medium:ps-gutter touch:bg-native-grouped-ground ios:two-pane:ground-to-window-edge ${IOS_GROUND_TO_THE_END}`;

export const GROUPED_GROUND = `${PAGE_GROUND} ios:two-pane:-ms-pane ios:two-pane:-me-pane ios:two-pane:ps-pane ios:two-pane:pe-pane`;

export const WINDOWS_CARD_PLATE =
  "windows:border-windows-stroke windows:bg-native-card windows:shadow-none";
