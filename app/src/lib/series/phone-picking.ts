import type { ComponentProps } from "svelte";

import {
  CROWDED_TITLE,
  SHEET_HEAD,
} from "#lib/components/ui/drawer/crowded-title.ts";
import type { Button } from "#lib/components/ui/button/index.ts";
import {
  DOCKED_BAR,
  DOCKED_ROW,
  FLOATING_WIDE_BAR,
} from "#lib/navigation/tab-bar.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";
import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";

import { backChip } from "./series-chip.ts";

export type BarControl = "close" | "done" | "selectAll";

type PickingButtonLook = Pick<
  ComponentProps<typeof Button>,
  "look" | "variant" | "class"
>;

export interface PhonePicking {
  readonly leading: readonly BarControl[];
  readonly trailing: readonly BarControl[];
  readonly endsWhenNonePicked: boolean;
  readonly hasDeselectAll: boolean;
  readonly title: string;
  readonly stacksCrowdedTitle: boolean;
  readonly toolbar: string;
  readonly toolbarRow: string;
  readonly action: string;
  readonly deleteAction: string;
  readonly iconSize: number | undefined;
  readonly close: string | undefined;
  readonly isIconOnly: boolean;
  readonly isDocked: boolean;
  readonly overTopBar: string;
  readonly selectAll: PickingButtonLook;
}

const TOP_BAR_PLACE =
  "fixed inset-bs-none inset-x-none z-series-bar flex flex-wrap items-center gap-sm";

const IOS_BAR_CAPSULE =
  "px-md whitespace-nowrap inline-auto min-inline-native-target";

export const IOS_DONE = `${IOS_BAR_CAPSULE} bg-native-button-primary text-native-on-button-primary shadow-none ios:backdrop-blur-none`;

const IOS_PICKING: PhonePicking = {
  leading: ["selectAll"],
  trailing: ["done"],
  endsWhenNonePicked: false,
  hasDeselectAll: true,
  title: `text-center min-inline-min ${CROWDED_TITLE}`,
  stacksCrowdedTitle: true,
  toolbar: FLOATING_WIDE_BAR,
  toolbarRow:
    "flex items-center justify-between gap-2xs block-full max-inline-full",
  action: "text-foreground disabled:text-faint",
  deleteAction: "text-danger",
  iconSize: undefined,
  close: undefined,
  isIconOnly: true,
  isDocked: false,
  selectAll: {
    look: "bar-button",
    class: `${IOS_BAR_CAPSULE} text-foreground`,
  },
  overTopBar: `${TOP_BAR_PLACE} ${SHEET_HEAD} ps-page-start pe-page-end pbs-safe-top pbe-sm ${NATIVE_TOP_BAR.edge} ${NATIVE_TOP_BAR.scrolled}`,
};

export const ANDROID_PICKING = {
  leading: ["close"],
  trailing: ["selectAll"],
  endsWhenNonePicked: true,
  hasDeselectAll: false,
  title: "min-inline-none",
  stacksCrowdedTitle: false,
  toolbar: `fixed inset-x-none inset-be-none z-tab-bar rounded-ss-native-sheet rounded-se-native-sheet ps-safe-start pbe-safe-bottom ${DOCKED_BAR}`,
  toolbarRow: `flex items-center justify-evenly px-lg ${DOCKED_ROW} max-medium:px-md`,
  action:
    "rounded-native-selection-action text-native-on-icon-button-plain block-native-toolbar-button inline-native-toolbar-button disabled:text-native-on-control-disabled",
  deleteAction: "text-native-on-button-destructive",
  iconSize: 24,
  close: `flex items-center justify-center rounded-full focus-visible:focus-ring ${backChip("android", "compact", "folded")}`,
  isIconOnly: true,
  isDocked: true,
  selectAll: { variant: "plain", class: "shrink-0 max-inline-full" },
  overTopBar: `${TOP_BAR_PLACE} ps-series-bar-start pe-[calc(var(--spacing-safe-end)+var(--spacing-md))] ${NATIVE_TOP_BAR.scrolled}`,
} as const satisfies PhonePicking;

export const PHONE_PICKING: Readonly<Record<PhonePlatform, PhonePicking>> = {
  ios: IOS_PICKING,
  android: ANDROID_PICKING,
};

/** The look stays while the window grows past a phone, since the bars are drawn once more before they leave. */
export function phonePickingLook(platform: Platform): PhonePicking {
  return PHONE_PICKING[platform === "ios" ? "ios" : "android"];
}
