/** Linux's segments and tabs: pills in a pill track. */
export const LINUX_SEGMENTS = {
  track: "gap-2xs rounded-full bg-chip p-xs",
  segment:
    "rounded-full px-segment-inline text-small font-medium min-block-segment-pill",
  chosen: "bg-raised font-semibold text-foreground shadow-segment",
  idle: "font-medium text-tab-idle hover:text-foreground",
} as const;
