import { cn } from "#lib/components/cn.ts";
import type { AlertTone } from "#lib/components/ui/alert/index.ts";
import {
  type ButtonLook,
  type ButtonSize,
  type ButtonVariant,
  variantClasses,
} from "#lib/components/ui/button/looks.ts";
import {
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

import { type ActionGroupLook, actionGroupLook } from "./action-group.ts";
import type { WidthClass } from "./breakpoints.ts";
import { hasTopTabBar, phoneOf, type PhonePlatform } from "./platform.ts";

export const KIT_BUTTON_ICON_SIZE = 20;

export interface ProblemButton {
  readonly look?: ButtonLook;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly class: string;
}

export interface ProblemLook {
  readonly section: string;
  readonly icon: string;
  readonly iconSize: number;
  readonly glyph: string;
  readonly media: string;
  readonly bookTitle: string;
  readonly title: string;
  readonly body: string;
  readonly detail: string;
  readonly actions: string;
  readonly button: ProblemButton;
}

export interface ProblemScreenLook extends ProblemLook {
  readonly head: string;
}

export interface BookProblemText {
  readonly lead: string;
  readonly cardTitle: string;
  readonly note: string;
  readonly caption: string;
  readonly noticeTitle: string;
  readonly noticeBody: string;
}

export interface BookProblemLook extends ProblemLook {
  readonly text: BookProblemText;
  readonly card: string;
  readonly chip: string;
  readonly notice: string;
  readonly noticeTone: AlertTone;
  readonly hasKitIcons: boolean;
}

const TODAYS_LOOK: ProblemLook = {
  section:
    "gap-md pbs-2xl medium:pbs-3xl expanded:pbs-problem-top max-inline-[min(100%,var(--container-problem))]",
  icon: "rounded-full bg-accent-soft text-accent block-header-badge inline-header-badge desktop:block-header-badge-desktop desktop:inline-header-badge-desktop",
  iconSize: 20,
  glyph: "desktop:block-header-icon-desktop desktop:inline-header-icon-desktop",
  media: "",
  bookTitle: "text-group-title font-semibold tracking-tight expanded:text-body",
  title: "text-problem-title font-bold tracking-tight",
  body: "text-reading text-muted desktop:text-reading-small",
  detail:
    "rounded-card bg-well px-list-row py-md font-mono text-caption break-all select-text",
  actions: "flex-col gap-sm self-stretch medium:flex-row medium:self-start",
  button: {
    look: "filled",
    class:
      "flex items-center justify-center rounded-full px-xl font-bold min-block-touch-target medium:rounded-control",
  },
};

const TODAYS_BOOK_PROBLEM_TEXT: BookProblemText = {
  lead: "text-body expanded:text-small",
  cardTitle: "text-body expanded:text-small",
  note: "text-small",
  caption: "text-small",
  noticeTitle: "text-small font-semibold",
  noticeBody: "text-small",
};

const ANDROID_BOOK_PROBLEM_LOOK: BookProblemLook = {
  ...TODAYS_LOOK,
  iconSize: 28,
  media:
    "rounded-full bg-native-button-secondary text-native-on-button-secondary block-problem-media inline-problem-media",
  bookTitle:
    "text-native-page-title/native-page-title font-native-page-title tracking-native-page-title",
  text: {
    lead: ROW_TITLE_TYPE,
    cardTitle:
      "text-native-group-heading/native-group-heading font-native-group-heading tracking-native-group-heading",
    note: ROW_SUBTITLE_TYPE,
    caption: ROW_SUBTITLE_TYPE,
    noticeTitle:
      "text-native-notice-label/native-notice-label font-native-notice-label tracking-native-notice-label",
    noticeBody:
      "text-native-notice-body/native-notice-body tracking-native-notice-body",
  },
  card: "border-0 grouped:bg-android-container-highest",
  chip: "inline-flex items-center rounded-native-segment border-0 inset-ring inset-ring-native-button-outline-edge bg-transparent px-lg py-none text-native-button/native-button font-native-button tracking-native-button text-foreground min-block-native-button-small",
  notice: "",
  noticeTone: "warning",
  hasKitIcons: true,
};

const EMPTY_TITLE_WEIGHT = "font-native-empty-title tracking-native-empty";
const EMPTY_BODY_WEIGHT = "font-native-empty-body tracking-native-empty";

export const EMPTY_TITLE_TYPE = `text-iphone-empty/native-empty ${EMPTY_TITLE_WEIGHT}`;

export const EMPTY_BODY_TYPE = `text-iphone-empty/native-empty ${EMPTY_BODY_WEIGHT}`;

const IPHONE_LOOK: BookProblemLook = {
  ...TODAYS_LOOK,
  iconSize: 41,
  media: "bg-transparent block-auto inline-auto",
  bookTitle:
    "text-iphone-empty/native-empty font-bold tracking-native-empty text-balance",
  text: {
    lead: `${ROW_TITLE_TYPE} text-muted`,
    cardTitle: `${ROW_TITLE_TYPE} font-semibold`,
    note: ROW_SUBTITLE_TYPE,
    caption:
      "text-native-notice-body leading-native-notice-body tracking-native-notice-body",
    noticeTitle: `${ROW_TITLE_TYPE} font-semibold`,
    noticeBody: ROW_SUBTITLE_TYPE,
  },
  card: "",
  chip: `rounded-full border-0 bg-ios-fill px-md py-xs font-regular ${ROW_SUBTITLE_TYPE}`,
  notice:
    "rounded-native-group border-transparent ios-grouped:rounded-native-group ios-grouped:bg-warning-soft",
  noticeTone: "warning",
  hasKitIcons: true,
};

const WINDOWS_LOOK: ProblemLook = {
  section: "gap-md pbs-xl max-inline-problem",
  icon: "text-foreground",
  iconSize: 24,
  glyph: "",
  media: "bg-transparent",
  bookTitle: "text-title font-semibold",
  title: "text-title font-semibold",
  body: "text-label font-regular",
  detail:
    "rounded-windows-control border border-windows-stroke bg-card px-md py-sm font-mono text-caption break-all select-text",
  actions: "flex-row gap-sm self-start",
  button: { variant: "primary", class: "" },
};

const ANDROID_LOOK: ProblemLook = {
  ...TODAYS_LOOK,
  button: {
    look: "filled",
    class:
      "flex items-center justify-center rounded-full px-xl font-bold min-block-touch-target",
  },
};

const IPAD_SCREEN_LOOK: ProblemScreenLook = {
  ...TODAYS_LOOK,
  section: "items-center gap-md px-xl text-center max-inline-problem",
  head: "flex-col gap-md",
  icon: "text-accent",
  iconSize: 41,
  glyph: "",
  title: `text-native-empty/native-empty ${EMPTY_TITLE_WEIGHT}`,
  body: `text-native-empty/native-empty ${EMPTY_BODY_WEIGHT} text-muted`,
  actions: "",
  button: { variant: "primary", size: "large", class: "" },
};

const PROBLEM_LOOKS = {
  android: ANDROID_LOOK,
  ios: TODAYS_LOOK,
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, ProblemLook>;

const BOOK_PROBLEM_LOOKS: Readonly<Record<PhonePlatform, BookProblemLook>> = {
  android: ANDROID_BOOK_PROBLEM_LOOK,
  ios: IPHONE_LOOK,
};

export function problemLook(platform: Platform): ProblemLook {
  return PROBLEM_LOOKS[platform];
}

export function problemScreenLook(
  platform: Platform,
  width: WidthClass,
): ProblemScreenLook {
  if (hasTopTabBar(platform, width)) {
    return IPAD_SCREEN_LOOK;
  }
  const look = problemLook(platform);
  return {
    ...look,
    section: `items-start ${look.section}`,
    head: "flex-wrap gap-md",
    title: `flex-1 ${look.title}`,
  };
}

export function bookProblemLook(
  platform: Platform,
  width: WidthClass,
): BookProblemLook {
  const look = platform === "android" ? platform : phoneOf(platform, width);
  return look === undefined
    ? {
        ...problemLook(platform),
        text: TODAYS_BOOK_PROBLEM_TEXT,
        card: "",
        chip: "",
        notice: "",
        noticeTone: "plain",
        hasKitIcons: false,
      }
    : BOOK_PROBLEM_LOOKS[look];
}

const WINDOWS_ACTION_GROUP: ActionGroupLook = {
  group: "flex flex-wrap items-center gap-sm",
  main: variantClasses("primary", "regular", false, "windows"),
  other: variantClasses("secondary", "regular", false, "windows"),
};

export function problemActionGroup(
  platform: Platform,
  width: WidthClass,
  today: ActionGroupLook,
): ActionGroupLook {
  if (platform === "windows") {
    return WINDOWS_ACTION_GROUP;
  }
  const look = actionGroupLook(platform, width, today);
  return platform === "android"
    ? { ...look, other: cn(look.other, "text-muted") }
    : look;
}
