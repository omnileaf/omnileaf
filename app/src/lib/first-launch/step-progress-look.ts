import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

export interface StepProgressLook {
  readonly shape: "dots" | "bar" | "count";
  readonly splitsTrack: boolean;
  readonly root: string;
  readonly track: string;
  readonly rule: string;
  readonly fill: string;
  readonly count: string;
}

const DOTS_LOOK: StepProgressLook = {
  shape: "dots",
  splitsTrack: false,
  root: "flex-1 gap-sm",
  track: "",
  rule: "",
  fill: "",
  count: "",
};

const BAR_LOOK: StepProgressLook = {
  shape: "bar",
  splitsTrack: false,
  root: "gap-md",
  track: "block-setup-bar-height inline-setup-bar",
  rule: "inset-bs-px bg-border block-px",
  fill: "bg-windows-accent",
  count: "text-caption",
};

const ANDROID_LOOK: StepProgressLook = {
  shape: "bar",
  splitsTrack: true,
  root: "flex-1 gap-xs",
  track: "flex gap-xs block-xs flex-1",
  rule: "flex-1 bg-native-accent-soft",
  fill: "bg-native-button-primary",
  count:
    "ps-sm pe-lg text-native-first-launch-note/native-first-launch-note font-native-first-launch-note tracking-native-first-launch-note",
};

const IOS_PHONE_LOOK: StepProgressLook = {
  ...DOTS_LOOK,
  shape: "count",
  root: "flex-1 justify-center",
  count:
    "text-native-group-footer/native-group-footer font-semibold tracking-native-group-footer",
};

const STEP_PROGRESS_LOOKS = {
  android: ANDROID_LOOK,
  ios: DOTS_LOOK,
  linux: DOTS_LOOK,
  macos: DOTS_LOOK,
  windows: BAR_LOOK,
} satisfies Record<Platform, StepProgressLook>;

export function stepProgressLook(
  platform: Platform,
  width: WidthClass,
): StepProgressLook {
  return phoneOf(platform, width) === "ios"
    ? IOS_PHONE_LOOK
    : STEP_PROGRESS_LOOKS[platform];
}
