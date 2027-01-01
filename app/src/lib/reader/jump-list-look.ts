import { cn } from "#lib/components/cn.ts";
import type { ButtonVariant } from "#lib/components/ui/button/looks.ts";
import { LINUX_FIELD } from "#lib/components/ui/input/linux-field.ts";
import type { ItemLook } from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { isPhone } from "#lib/page/platform.ts";
import { GROUPED_FOOTNOTE_TYPE } from "#lib/library/group-look.ts";
import { GROUP_PLATE } from "#lib/page/plates.ts";

export interface JumpListLook {
  readonly root: string;
  readonly find: string;
  readonly findIconSize: number;
  readonly tools: string;
  readonly list: string;
  readonly row: ItemLook;
  readonly rowLayout: string;
  readonly progressRow: string;
  readonly current: string;
  readonly titleLine: string;
  /** Gives the book being read its name whole once large text leaves too little room beside its badge. */
  readonly currentLineInLargeText: string;
  readonly title: string;
  readonly bookmark: string;
  readonly currentTitle: string;
  readonly currentDetail: string;
  readonly missingRow: string;
  readonly missingTitle: string;
  readonly readTitle: string;
  readonly readingBadge: string;
  readonly hasKitIcons: boolean;
  readonly detailIcon: string;
  readonly detail: string;
  readonly progress: string;
}

export type CrowdedShow = "menu" | "own-row";

export interface JumpListPhoneLook extends JumpListLook {
  readonly sheetList: string;
}

export interface JumpListPhoneTools {
  readonly sort: ButtonVariant;
  readonly sortTone: string;
  readonly crowdedShow: CrowdedShow;
  readonly crowdedButton: ButtonVariant;
  readonly crowded: string;
  readonly crowdedSort: string;
  readonly isCrowdedAtLargeText: boolean;
}

export const JUMP_LIST_LOOK: JumpListLook = {
  root: "flex flex-col gap-sm",
  find: `gap-sm rounded-shadcn-control border border-border bg-background px-md text-muted min-block-touch-target focus-within:border-accent expanded:min-block-pointer-button ${LINUX_FIELD}`,
  findIconSize: 16,
  tools: "flex items-stretch gap-sm",
  list: "flex flex-col overflow-hidden max-expanded:divide-y max-expanded:divide-border max-expanded:rounded-shadcn-control max-expanded:border max-expanded:border-border expanded:gap-2xs",
  row: "reader-jump-row",
  rowLayout: "",
  progressRow: "",
  current: "border-accent bg-hover",
  titleLine: "flex items-center gap-sm min-inline-none",
  currentLineInLargeText: "",
  title: "truncate text-body font-medium expanded:text-small",
  bookmark: "",
  currentTitle: "",
  currentDetail: "",
  missingRow: "text-muted",
  missingTitle: "line-through",
  readTitle: "text-muted",
  readingBadge: "",
  hasKitIcons: false,
  detailIcon: "shrink-0",
  detail:
    "flex items-center gap-xs text-small text-muted expanded:text-caption",
  progress: "",
};

const PHONE_LOOK: JumpListLook = {
  root: "flex flex-col gap-md",
  find: "mx-lg gap-sm rounded-full bg-input-group px-md text-muted min-block-native-target focus-within:focus-ring",
  findIconSize: 16,
  tools: "flex items-center gap-sm px-lg",
  list: "row-rules flex flex-col overflow-hidden",
  row: "row",
  rowLayout: "flex-col items-stretch gap-2xs",
  progressRow: "",
  current: "",
  titleLine: "flex items-center gap-sm min-inline-none",
  currentLineInLargeText: "",
  title: "truncate",
  bookmark: "",
  currentTitle: "",
  currentDetail: "",
  missingRow: "text-muted",
  missingTitle: "",
  readTitle: "text-muted",
  readingBadge: "",
  hasKitIcons: false,
  detailIcon: "shrink-0",
  detail: "flex items-center gap-xs",
  progress: "",
};

const PHONE_LOOKS: Partial<Record<Platform, JumpListPhoneLook>> = {
  ios: {
    ...PHONE_LOOK,
    list: cn(PHONE_LOOK.list, "mx-lg border", GROUP_PLATE),
    rowLayout: "grid grid-cols-setting-grid content-center gap-x-md gap-y-none",
    titleLine: "col-start-1 flex items-center gap-sm min-inline-none",
    currentLineInLargeText: "flex-wrap gap-y-none",
    bookmark: "text-accent",
    currentTitle: "font-semibold! text-native-on-jump-current",
    readTitle: "",
    readingBadge: `bg-transparent px-none ${GROUPED_FOOTNOTE_TYPE}`,
    hasKitIcons: true,
    detail: "col-start-1 flex items-center gap-xs",
    detailIcon: "shrink-0 block-md inline-md",
    progress:
      "col-start-2 row-span-2 row-start-1 self-center block-xs inline-history-bar",
    sheetList: "flex-1 overflow-y-auto pbs-md pbe-sheet-bottom",
  },
  android: {
    ...PHONE_LOOK,
    root: "flex flex-1 flex-col gap-sm min-block-none",
    list: "row-rules flex flex-1 flex-col overflow-y-auto min-block-none",
    rowLayout: cn(PHONE_LOOK.rowLayout, "justify-center"),
    progressRow:
      "data-progress:justify-start data-progress:py-md data-progress:min-block-list-row-progress",
    titleLine: "flex flex-wrap items-center gap-x-sm gap-y-xs min-inline-none",
    bookmark: "text-muted",
    current:
      "bg-native-jump-current [--native-color-progress-rest:var(--native-color-jump-current-progress-rest)]",
    currentTitle: "text-native-on-jump-current",
    currentDetail: "text-native-on-jump-current",
    readTitle: "",
    find: "mx-lg gap-sm rounded-full bg-input-group px-lg text-foreground min-block-native-outlined-field focus-within:focus-ring",
    findIconSize: 24,
    missingRow: "",
    missingTitle: "opacity-38",
    readingBadge:
      "bg-native-button-primary px-sm py-none text-native-tab leading-native-tab font-native-tab tracking-native-tab text-native-on-button-primary block-xl",
    hasKitIcons: true,
    detailIcon: "shrink-0 block-lg inline-lg",
    progress: "mbs-icon-gap inline-reader-jump-progress",
    sheetList: "flex flex-1 flex-col pbs-sm pbe-safe-bottom min-block-none",
  },
};

const IOS_TOOLS: JumpListPhoneTools = {
  sort: "secondary",
  sortTone: "",
  crowdedShow: "menu",
  crowdedButton: "secondary",
  crowded: "flex-wrap",
  crowdedSort: "",
  isCrowdedAtLargeText: false,
};

const IPAD_TOOLS: JumpListPhoneTools = {
  ...IOS_TOOLS,
  crowded:
    "-my-xs scrollbar-none touch-pan-x scroll-px-lg overflow-x-auto py-xs *:shrink-0",
};

const ANDROID_TOOLS: JumpListPhoneTools = {
  sort: "plain",
  sortTone: "text-muted",
  crowdedShow: "own-row",
  crowdedButton: "outline",
  crowded: "grid grid-cols-2",
  crowdedSort:
    "col-span-full min-inline-[calc(50%-var(--spacing-xs))] justify-self-start",
  isCrowdedAtLargeText: true,
};

/** Answers at every width, since a button on its way out still asks for its look once the screen has turned too wide for a phone's. */
export function jumpListPhoneTools(
  platform: Platform,
  isOnIpad: boolean,
): JumpListPhoneTools {
  if (platform === "android") {
    return ANDROID_TOOLS;
  }
  return isOnIpad ? IPAD_TOOLS : IOS_TOOLS;
}

export function jumpListPhoneLook(
  platform: Platform,
  width: WidthClass,
): JumpListPhoneLook | undefined {
  return isPhone(platform, width) ? PHONE_LOOKS[platform] : undefined;
}
