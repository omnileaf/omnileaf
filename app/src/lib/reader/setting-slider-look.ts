import type { PhonePlatform } from "#lib/page/platform.ts";

import {
  ANDROID_PHONE_LOOK,
  type ProgressSliderLook,
} from "./page-slider-look.ts";

export interface SettingSliderLook {
  readonly slider: ProgressSliderLook;
  readonly root: string;
  readonly input: string;
}

const IPHONE_SLIDER: ProgressSliderLook = {
  root: "relative rounded-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
  track:
    "absolute inset-none my-auto overflow-hidden rounded-full bg-native-progress-track block-slider-track",
  fill: "absolute inset-y-none inset-s-none bg-accent reader-progress-fill",
  thumb:
    "absolute inset-y-none reader-setting-thumb my-auto rounded-full bg-native-switch-thumb shadow-native-shadow-glass",
};

export const PHONE_SETTING_SLIDERS: Readonly<
  Record<PhonePlatform, SettingSliderLook>
> = {
  android: {
    slider: ANDROID_PHONE_LOOK,
    root: "flex flex-none touch-none select-none",
    input: "block-touch-target",
  },
  ios: {
    slider: IPHONE_SLIDER,
    root: "flex flex-none touch-none select-none block-native-target",
    input: "block-native-target",
  },
};
