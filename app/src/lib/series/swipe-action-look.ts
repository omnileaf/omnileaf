import type { SwipeOutcome } from "./swipe";

type SwipeStage = "short" | "acting" | "resting";

export interface SwipeActionLook {
  readonly panel: string;
  readonly action: string;
  readonly content: string;
  readonly iconSize: number;
  readonly icon: string;
  readonly showsLabel: boolean;
}

export type SwipeLooks = Readonly<Record<SwipeStage, SwipeActionLook>>;

export const ROW_SWIPE_MOTION = {
  settle:
    "not-android:motion-safe:transition-transform not-android:motion-safe:duration-slide android:medium:motion-safe:transition-transform android:medium:motion-safe:duration-slide android:max-medium:motion-sheets:transition-transform android:max-medium:motion-sheets:duration-spatial android:max-medium:motion-sheets:ease-spatial",
  actionsFade:
    "not-android:motion-safe:transition-opacity not-android:motion-safe:duration-slide android:medium:motion-safe:transition-opacity android:medium:motion-safe:duration-slide android:max-medium:motion-sheets:transition-opacity android:max-medium:motion-sheets:duration-effects android:max-medium:motion-sheets:ease-effects",
};

const PLAIN_LOOK: SwipeActionLook = {
  panel: "bg-accent px-sm text-on-accent",
  action:
    "flex-col gap-2xs px-md text-caption font-bold min-block-touch-target",
  content: "shrink-0 flex-col gap-2xs",
  iconSize: 20,
  icon: "",
  showsLabel: true,
};

export const PLAIN_SWIPE_LOOKS: SwipeLooks = {
  short: PLAIN_LOOK,
  acting: PLAIN_LOOK,
  resting: PLAIN_LOOK,
};

const TONAL_PANEL = "bg-native-row-current px-md text-native-on-row-current";

const ANDROID_ICON_GROWTH =
  "transition-transform duration-morph ease-emphasized";

const ANDROID_LABEL =
  "px-md text-native-button/native-button font-native-button tracking-native-button min-block-touch-target";

const ANDROID_ACTING_LOOK: SwipeActionLook = {
  panel: TONAL_PANEL,
  action: `${ANDROID_LABEL} whitespace-nowrap`,
  content: "shrink-0 gap-sm",
  iconSize: 24,
  icon: ANDROID_ICON_GROWTH,
  showsLabel: true,
};

const ANDROID_RESTING_LOOK: SwipeActionLook = {
  ...ANDROID_ACTING_LOOK,
  action: `${ANDROID_LABEL} min-inline-none`,
  content: "gap-sm text-start wrap-anywhere min-inline-none",
};

export const ANDROID_SWIPE_LOOKS: SwipeLooks = {
  short: {
    panel: "bg-chip px-md text-muted",
    action: "px-md min-block-touch-target",
    content: "shrink-0",
    iconSize: 24,
    icon: `${ANDROID_ICON_GROWTH} scale-85`,
    showsLabel: false,
  },
  acting: ANDROID_ACTING_LOOK,
  resting: ANDROID_RESTING_LOOK,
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
