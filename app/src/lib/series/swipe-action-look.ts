import type { SwipeOutcome } from "./swipe";

type SwipeStage = "short" | "acting" | "resting";

export interface SwipeActionLook {
  readonly panel: string;
  readonly action: string;
  readonly content: string;
  readonly iconSize: number;
  readonly showsLabel: boolean;
}

export type SwipeLooks = Readonly<Record<SwipeStage, SwipeActionLook>>;

const PLAIN_LOOK: SwipeActionLook = {
  panel: "bg-accent px-sm text-on-accent",
  action:
    "flex-col gap-2xs px-md text-caption font-bold min-block-touch-target",
  content: "flex-col gap-2xs",
  iconSize: 20,
  showsLabel: true,
};

export const PLAIN_SWIPE_LOOKS: SwipeLooks = {
  short: PLAIN_LOOK,
  acting: PLAIN_LOOK,
  resting: PLAIN_LOOK,
};

const TONAL_PANEL = "bg-native-row-current px-md text-native-on-row-current";

const ANDROID_LABELLED_LOOK: SwipeActionLook = {
  panel: TONAL_PANEL,
  action:
    "px-md text-native-button/native-button font-native-button tracking-native-button whitespace-nowrap min-block-touch-target",
  content: "gap-sm",
  iconSize: 24,
  showsLabel: true,
};

export const ANDROID_SWIPE_LOOKS: SwipeLooks = {
  short: {
    panel: "bg-chip px-md text-muted",
    action: "px-md min-block-touch-target",
    content: "",
    iconSize: 24,
    showsLabel: false,
  },
  acting: ANDROID_LABELLED_LOOK,
  resting: ANDROID_LABELLED_LOOK,
};

export function swipeStageOf(
  isRevealed: boolean,
  letGo: SwipeOutcome,
): SwipeStage {
  if (isRevealed) {
    return "resting";
  }
  return letGo.kind === "act" ? "acting" : "short";
}
