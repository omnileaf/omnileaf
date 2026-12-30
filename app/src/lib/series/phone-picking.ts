import {
  DOCKED_BAR,
  DOCKED_ROW,
  FLOATING_BAR,
} from "#lib/navigation/tab-bar.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";
import { ANDROID_TOP_APP_BAR, NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";

import { backChip } from "./series-chip.ts";

export type BarControl = "close" | "done" | "selectAll";

export interface PhonePicking {
  readonly leading: readonly BarControl[];
  readonly trailing: readonly BarControl[];
  readonly endsWhenNonePicked: boolean;
  readonly hasDeselectAll: boolean;
  readonly title: string;
  readonly toolbar: string;
  readonly toolbarRow: string;
  readonly action: string;
  readonly deleteAction: string;
  readonly iconSize: number | undefined;
  readonly close: string | undefined;
  readonly isIconOnly: boolean;
  readonly isDocked: boolean;
  readonly overTopBar: string | undefined;
}

const IOS_PICKING: PhonePicking = {
  leading: ["selectAll"],
  trailing: ["done"],
  endsWhenNonePicked: false,
  hasDeselectAll: true,
  title: "text-center",
  toolbar: FLOATING_BAR,
  toolbarRow: "flex items-center gap-2xs max-inline-full",
  action: "disabled:text-faint",
  deleteAction: "",
  iconSize: undefined,
  close: undefined,
  isIconOnly: true,
  isDocked: false,
  overTopBar: undefined,
};

export const ANDROID_PICKING = {
  leading: ["close"],
  trailing: ["selectAll"],
  endsWhenNonePicked: true,
  hasDeselectAll: false,
  title: "",
  toolbar: `fixed inset-x-none inset-be-none z-tab-bar rounded-ss-native-sheet rounded-se-native-sheet ps-safe-start pbe-safe-bottom ${DOCKED_BAR}`,
  toolbarRow: `flex items-center justify-evenly px-lg ${DOCKED_ROW} max-medium:px-md`,
  action:
    "rounded-native-selection-action text-native-on-icon-button-plain block-native-toolbar-button inline-native-toolbar-button disabled:text-native-on-control-disabled",
  deleteAction: "text-native-on-button-destructive",
  iconSize: 24,
  close: `flex items-center justify-center rounded-full focus-visible:focus-ring ${backChip("android", "compact", "folded")}`,
  isIconOnly: true,
  isDocked: true,
  overTopBar: `fixed inset-bs-none inset-x-none z-series-bar flex flex-wrap items-center gap-sm ps-series-bar-start pe-[calc(var(--spacing-safe-end)+var(--spacing-md))] ${ANDROID_TOP_APP_BAR} ${NATIVE_TOP_BAR.scrolled}`,
} as const satisfies PhonePicking;

export const PHONE_PICKING: Readonly<Record<PhonePlatform, PhonePicking>> = {
  ios: IOS_PICKING,
  android: ANDROID_PICKING,
};

/** The look stays while the window grows past a phone, since the bars are drawn once more before they leave. */
export function phonePickingLook(platform: Platform): PhonePicking {
  return PHONE_PICKING[platform === "ios" ? "ios" : "android"];
}
