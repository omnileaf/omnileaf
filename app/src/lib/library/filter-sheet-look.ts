import { ChevronsUpDown } from "@lucide/svelte";

export const ANDROID_FILTER_SHEET = {
  header: "flex items-center gap-sm ps-lg pe-md pbe-xs",
  title:
    "flex-1 text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
  body: "flex flex-1 flex-col overflow-y-auto pbe-sm min-block-none",
  footlessBody:
    "flex flex-1 flex-col overflow-y-auto pbe-native-sheet-foot-bottom min-block-none",
  foot: "flex flex-col px-lg pbs-md pbe-native-sheet-foot-bottom",
  rule: "border-bs border-native-sheet-rule",
  headRule: "border-be border-native-sheet-rule",
} as const;

/** Where a tablet or a phone on its side shows the filter sheet: over the page from the end, its contents as far in as its title. */
export const ANDROID_SIDE_SHEET = {
  panel:
    "inline-android-side-sheet rounded-s-android-lg border-none bg-native-sheet shadow-android-level-1",
  header:
    "flex flex-wrap items-center justify-end gap-x-xs ps-xl pe-md pbs-xl pbe-lg",
  title:
    "flex-auto text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
  body: "flex flex-1 flex-col overflow-y-auto ps-sm pbe-sm min-block-none",
  foot: "px-xl pbs-lg pbe-xl",
  count: "text-native-row-subtitle text-muted",
} as const;

/** The room and type a phone gives the segments, which it otherwise takes from its width. */
export const ANDROID_PANEL_SEGMENTS = {
  small:
    "gap-sm px-lg text-native-segment leading-native-segment tracking-native-segment large:text-native-segment",
  regular: "px-md",
} as const;

export const ANDROID_PANEL_TIGHT_SEGMENTS = "px-sm";

export const FILTER_SETTING_LABEL_TYPE =
  "text-native-segment/native-segment font-native-segment tracking-native-segment";

export const ANDROID_SUBHEADING = `text-native-on-button-plain ${FILTER_SETTING_LABEL_TYPE}`;

export const ANDROID_FILTER_HEADING = `pbs-md pbe-sm ps-lg ${ANDROID_SUBHEADING}`;

/** A section's name in the side sheet, which stands 44px tall where the phone's sheet has 40. */
export const ANDROID_SIDE_SHEET_HEADING = `pbs-lg pbe-sm ps-lg ${ANDROID_SUBHEADING}`;

export const ANDROID_FILTER_CHIP = {
  chip: "flex shrink-0 items-center gap-sm rounded-native-segment border-0 px-lg text-native-button/native-button font-native-button tracking-native-button whitespace-nowrap block-auto min-block-native-button-small touch:touch-target-around",
  chosen: "bg-native-accent-soft ps-sm text-native-on-button-secondary",
  other: "text-muted inset-ring inset-ring-native-button-outline-edge",
} as const;

export const ANDROID_SUGGESTION_CHIP = {
  chip: `${ANDROID_FILTER_CHIP.chip} bg-transparent ps-sm pe-lg text-foreground inset-ring inset-ring-native-button-outline-edge max-inline-full`,
  plus: "shrink-0 text-native-on-button-plain",
  plusSize: 18,
} as const;

export const ANDROID_VIEW_SETTING = {
  stacked: "flex flex-col ps-lg pe-xl pbs-sm pbe-md",
} as const;

export const ANDROID_VIEW_SETTING_LOOKS = {
  atRowEnd: {
    setting: "flex flex-wrap items-center gap-x-lg gap-y-sm ps-lg pe-xl py-sm",
    words: "flex-1",
    line: "basis-full",
    isAtRowEnd: true,
  },
  underName: {
    setting: "flex flex-col gap-sm ps-lg pe-xl py-sm",
    words: "",
    line: "",
    isAtRowEnd: false,
  },
} as const;

export const MAC_INSPECTOR = {
  heading:
    "text-native-title-bar-title/native-title-bar-title font-native-title-bar-title tracking-native-title-bar-title macos:inactive:text-muted",
  label:
    "text-native-inspector-label/native-inspector-label font-native-inspector-label tracking-native-inspector-label",
  section:
    "gap-sm py-native-inspector-section border-be border-native-row-rule last:border-be-0",
  group: "flex flex-col gap-sm",
  note: "text-native-inspector-note/native-inspector-note tracking-native-inspector-note text-muted",
  select: {
    fieldClass:
      "rounded-native-button border-0 bg-native-button-secondary ps-md text-native-button/native-button font-native-button block-native-button macos:shadow-none",
    icon: ChevronsUpDown,
    iconSize: 11,
  },
} as const;

export const MAC_INSPECTOR_CHIP = {
  group: "flex flex-wrap gap-native-inspector-chip-gap",
  chip: "flex shrink-0 items-center gap-xs rounded-native-button px-native-inspector-chip-inline text-native-button/native-button font-native-button tracking-native-button whitespace-nowrap inset-ring inset-ring-native-control-stroke transition-control min-block-native-button",
  iconSize: 12,
  chosen:
    "bg-native-accent-soft text-native-on-button-link active:inset-shadow-[0_0_0_100px_var(--color-native-row-rule)]",
  other:
    "bg-native-button-secondary text-native-on-button-secondary hover:bg-native-control-fill-hover active:bg-native-control-fill-pressed",
} as const;

export const MAC_INSPECTOR_SMART = {
  group:
    "flex flex-col overflow-hidden rounded-native-group bg-native-group px-native-inspector-group-inline",
  row: "flex items-center gap-md text-start inline-full min-block-native-inspector-row border-be border-native-row-rule last:border-be-0",
  words: "flex flex-1 flex-col py-sm",
  title: MAC_INSPECTOR.label,
  description:
    "text-native-inspector-note/native-inspector-note tracking-native-list-sub text-muted",
} as const;

export const MAC_INSPECTOR_PANEL = {
  aside:
    "fixed inset-y-none inset-e-none z-series-bar flex flex-col border-s border-native-top-bar-scrolled-edge bg-background inline-native-inspector",
  head: "flex items-center px-lg min-block-native-inspector-title",
  headRule: "border-be border-native-top-bar-scrolled-edge",
  title: MAC_INSPECTOR.heading,
  foot: "px-lg pbs-md pbe-lg",
  count: "flex-1 text-native-inspector-label/native-inspector-label",
  hasBadgeAndClose: false,
  reset: { variant: "secondary", size: "small" },
} as const;

export const LINUX_FILTER = {
  heading: "text-small font-semibold text-muted",
  following: "pbs-md",
  chipGroup: "flex flex-wrap gap-x-sm gap-y-md",
  moreChip: "border-field bg-input-fill hover:bg-hover",
} as const;

export const DOCKED_PANEL = {
  aside:
    "sticky inset-bs-docked-top flex flex-col self-start border-s border-sidebar-edge bg-sidebar block-docked-fill",
  head: "flex items-center gap-md ps-lg pe-sm pbs-lg pbe-sm",
  headRule: "",
  title: "text-body font-semibold",
  foot: "ps-lg pe-sm pbs-md pbe-md",
  count: "flex-1 text-small",
  hasBadgeAndClose: true,
  reset: {
    look: "text",
    class: "rounded-badge px-sm text-small block-panel-button",
  },
} as const;

/** Stands beside the whole page under its header, so its head is ruled off at rest too. */
export const LINUX_DOCKED_PANEL = {
  ...DOCKED_PANEL,
  head: "flex items-center gap-md border-be border-border px-lg pbs-lg pbe-md",
  foot: "px-lg pbs-md pbe-md",
} as const;
