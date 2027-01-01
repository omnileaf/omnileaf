import { cn } from "#lib/components/cn.ts";
import { variantClasses } from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { emptyPageWidth } from "#lib/page/action-group.ts";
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
  readonly body: string;
  readonly actions: string;
  /** Leaves the words beside the buttons their room in a low window. */
  readonly actionsInLargeText: string;
  readonly section: string;
  readonly sectionBetweenBars: string;
  readonly room: string;
  readonly scrollsWords: boolean;
  readonly words: string;
  readonly loadingBetweenBars: string;
  readonly media: string;
  readonly mediaBetweenBars: string;
  readonly iconSize: number;
  readonly title: string;
  readonly titleInLargeText: string;
  readonly tryAgain: string;
  readonly nextPage: string;
  readonly buttonIconSize: number;
  readonly hasKitIcons: boolean;
}

const TODAYS_BUTTON =
  "flex items-center gap-sm rounded-shadcn-button px-lg text-body font-medium transition-control min-block-touch-target expanded:text-small expanded:min-block-pointer-button";

const TODAYS_ACTIONS = "flex flex-wrap justify-center gap-sm";

const TODAYS_ROOM = {
  section: "px-xl",
  sectionBetweenBars: "px-xl",
  actionsInLargeText: "",
  room: "",
  scrollsWords: false,
  loadingBetweenBars: "",
};

const TODAYS_LOOK: PageProblemLook = {
  body: "text-small",
  actions: TODAYS_ACTIONS,
  ...TODAYS_ROOM,
  words:
    "flex flex-col items-center gap-sm text-center max-inline-page-problem",
  media: "",
  mediaBetweenBars: "",
  iconSize: 20,
  title: "text-group-title font-semibold text-foreground expanded:text-body",
  titleInLargeText: "",
  tryAgain: `${TODAYS_BUTTON} border border-border bg-card text-foreground not-aria-disabled:hover:bg-hover not-aria-disabled:active:bg-pressed aria-disabled:text-native-on-button-disabled`,
  nextPage: `${TODAYS_BUTTON} bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-pressed`,
  buttonIconSize: 16,
  hasKitIcons: false,
};

/** Centres what is between them on the screen, and gives way only down to the edge each keeps clear. */
const ANDROID_SPACERS =
  "px-xl before:-mbe-lg before:flex-1 after:-mbs-lg after:flex-1";

const ANDROID_MEDIA = "bg-transparent text-muted block-auto inline-auto";

const ANDROID_LOOK: PageProblemLook = {
  body: "text-small",
  actions: `${TODAYS_ACTIONS} shrink-0`,
  actionsInLargeText: "low-and-wide:flex-col low-and-wide:flex-nowrap",
  section: `${ANDROID_SPACERS} before:min-block-page-problem-block after:min-block-page-problem-over-count`,
  sectionBetweenBars: `${ANDROID_SPACERS} before:min-block-page-problem-under-bar after:min-block-page-problem-over-bar low-and-wide:flex-row low-and-wide:ps-page-start low-and-wide:pe-page-end low-and-wide:pbs-page-problem-under-bar low-and-wide:pbe-page-problem-over-bar low-and-wide:before:hidden low-and-wide:after:hidden`,
  room: "overflow-y-auto min-block-none max-block-full",
  loadingBetweenBars: "low-and-wide:flex-row",
  scrollsWords: true,
  words:
    "flex flex-col items-center gap-lg text-center max-inline-page-problem-android",
  media: ANDROID_MEDIA,
  mediaBetweenBars: `${ANDROID_MEDIA} low-and-wide:hidden`,
  iconSize: 48,
  title:
    "mbs-none text-native-empty/native-empty font-normal tracking-native-empty text-foreground",
  titleInLargeText:
    "low-and-wide:text-native-row-title low-and-wide:leading-native-row-title",
  tryAgain: cn(
    variantClasses("outline", "regular", false, "android"),
    "text-muted aria-disabled:text-native-on-control-disabled aria-disabled:inset-ring-native-control-disabled",
  ),
  nextPage: variantClasses("primary", "regular", false, "android"),
  buttonIconSize: KIT_BUTTON_ICON_SIZE,
  hasKitIcons: true,
};

function appleLook(width: WidthClass): PageProblemLook {
  const actions = problemActionGroup("ios", width, TODAYS_PROBLEM_ACTIONS);
  const book = bookProblemLook("ios", width);
  const section = "px-lg py-page-problem-block";
  const media = `${book.media} text-native-on-button-plain`;
  return {
    section,
    sectionBetweenBars: section,
    actionsInLargeText: "",
    room: "overflow-y-auto min-block-none",
    loadingBetweenBars: "",
    scrollsWords: true,
    words: "flex flex-col items-center gap-sm text-center",
    media,
    mediaBetweenBars: media,
    iconSize: book.iconSize,
    title: `mbs-none ${EMPTY_TITLE_TYPE} text-balance text-foreground`,
    titleInLargeText: "",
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
  if (platform === "android") {
    return ANDROID_LOOK;
  }
  const drawnFor = emptyPageWidth(platform, width);
  return phoneOf(platform, drawnFor) === "ios"
    ? appleLook(drawnFor)
    : TODAYS_LOOK;
}
