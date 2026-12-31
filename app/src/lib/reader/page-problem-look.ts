import { cn } from "#lib/components/cn.ts";
import { variantClasses } from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";
import {
  bookProblemLook,
  EMPTY_BODY_TYPE,
  EMPTY_TITLE_TYPE,
  KIT_BUTTON_ICON_SIZE,
  problemActionGroup,
} from "#lib/page/problem-look.ts";

import { TODAYS_PROBLEM_ACTIONS } from "./problem-actions.ts";

export interface PageProblemLook {
  readonly isOnSurface: boolean;
  readonly body: string;
  readonly actions: string;
  readonly section: string;
  readonly room: string;
  readonly scrollsWords: boolean;
  readonly words: string;
  readonly media: string;
  readonly iconSize: number;
  readonly title: string;
  readonly tryAgain: string;
  readonly nextPage: string;
  readonly buttonIconSize: number;
  readonly hasKitIcons: boolean;
}

const TODAYS_BUTTON =
  "flex items-center gap-sm rounded-shadcn-button px-lg text-body font-medium transition-control min-block-touch-target expanded:text-small expanded:min-block-pointer-button";

const TODAYS_ACTIONS = "flex flex-wrap justify-center gap-sm";

const TODAYS_ROOM = { section: "px-xl", room: "", scrollsWords: false };

const TODAYS_LOOK: PageProblemLook = {
  isOnSurface: false,
  body: "text-small",
  actions: TODAYS_ACTIONS,
  ...TODAYS_ROOM,
  words:
    "flex flex-col items-center gap-sm text-center max-inline-page-problem",
  media: "",
  iconSize: 20,
  title: "text-group-title font-semibold expanded:text-body",
  tryAgain: `${TODAYS_BUTTON} border border-border bg-card not-aria-disabled:hover:bg-hover not-aria-disabled:active:bg-pressed aria-disabled:text-native-on-button-disabled`,
  nextPage: `${TODAYS_BUTTON} bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-pressed`,
  buttonIconSize: 16,
  hasKitIcons: false,
};

const ANDROID_PHONE_LOOK: PageProblemLook = {
  isOnSurface: true,
  body: "text-small",
  actions: TODAYS_ACTIONS,
  ...TODAYS_ROOM,
  words:
    "flex flex-col items-center gap-lg text-center max-inline-page-problem-android",
  media: "bg-transparent text-muted block-auto inline-auto",
  iconSize: 48,
  title:
    "mbs-none text-native-empty/native-empty font-normal tracking-native-empty text-foreground",
  tryAgain: cn(
    variantClasses("outline", "regular", false, "android"),
    "text-muted aria-disabled:text-native-on-control-disabled aria-disabled:inset-ring-native-control-disabled",
  ),
  nextPage: variantClasses("primary", "regular", false, "android"),
  buttonIconSize: KIT_BUTTON_ICON_SIZE,
  hasKitIcons: true,
};

function iPhoneLook(width: WidthClass): PageProblemLook {
  const actions = problemActionGroup("ios", width, TODAYS_PROBLEM_ACTIONS);
  const book = bookProblemLook("ios", width);
  return {
    isOnSurface: true,
    section: "px-lg py-page-problem-block",
    room: "overflow-y-auto min-block-none",
    scrollsWords: true,
    words: "flex flex-col items-center gap-sm text-center",
    media: `${book.media} text-native-on-button-plain`,
    iconSize: book.iconSize,
    title: `mbs-none ${EMPTY_TITLE_TYPE} text-balance text-foreground`,
    body: `${EMPTY_BODY_TYPE} text-balance max-inline-page-problem-iphone`,
    actions: `${actions.group} shrink-0`,
    tryAgain: `${actions.other} order-1 aria-disabled:opacity-60`,
    nextPage: actions.main,
    buttonIconSize: KIT_BUTTON_ICON_SIZE,
    hasKitIcons: true,
  };
}

export function pageProblemLook(
  platform: Platform,
  width: WidthClass,
): PageProblemLook {
  switch (phoneOf(platform, width)) {
    case "android":
      return ANDROID_PHONE_LOOK;
    case "ios":
      return iPhoneLook(width);
    case undefined:
      return TODAYS_LOOK;
  }
}
