const HEADER =
  "flex shrink-0 items-center justify-center rounded-full block-header-badge inline-header-badge";

const IOS_COUNT =
  "inline-flex items-center justify-center rounded-full bg-native-bar-badge px-native-bar-badge-inline font-native-bar-badge text-native-on-bar-badge tabular-nums";

export const BADGE_LOOKS = {
  count: "rounded-label-badge bg-accent font-medium text-on-accent",
  "bar-count": `${IOS_COUNT} text-native-bar-count block-native-bar-badge min-inline-native-bar-badge`,
  "row-count": `${IOS_COUNT} text-caption min-block-[max(var(--spacing-native-bar-badge),1lh)] min-inline-[max(var(--spacing-native-bar-badge),1lh)]`,
  "android-count":
    "inline-flex items-center justify-center rounded-full bg-danger-fill px-2xs text-native-count-badge/native-count-badge font-medium tracking-native-count-badge text-on-danger tabular-nums min-block-lh min-inline-[1lh]",
  condition:
    "inline-flex shrink-0 items-center gap-xs rounded-full bg-accent-soft text-detail font-semibold",
  filter:
    "inline-flex shrink-0 items-center gap-2xs rounded-control border border-border bg-card text-small font-medium linux:rounded-full",
  secondary:
    "inline-flex items-center rounded-label-badge bg-chip px-sm py-2xs text-caption font-medium text-on-chip",
  outline:
    "inline-flex items-center rounded-label-badge border border-border px-sm py-2xs text-caption font-medium",
  status:
    "inline-flex shrink-0 items-center rounded-native-button-small bg-native-button-secondary text-native-button-small leading-none font-native-button text-muted block-native-status-badge px-native-status-badge-inline",
  "header-accent": `${HEADER} bg-accent-soft text-accent`,
  "header-quiet": `${HEADER} bg-chip text-foreground`,
  "header-danger": `${HEADER} bg-danger-soft text-danger`,
} satisfies Record<string, string>;

export type BadgeLook = keyof typeof BADGE_LOOKS;
