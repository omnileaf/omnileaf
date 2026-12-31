import type {
  ButtonLook,
  ButtonVariant,
} from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { CARD_PLATE } from "#lib/page/plates.ts";

import type { ReportRowsLook } from "./report-rows-look.ts";

export interface ReportButton {
  readonly look?: ButtonLook;
  readonly variant?: ButtonVariant;
  readonly class: string;
}

export interface ReportLook {
  readonly card: string;
  readonly field: string;
  readonly send: ReportButton;
}

const PLATED_CARD = `rounded-card border border-border bg-card px-lg py-field-card-block ${CARD_PLATE} linux:border-0 linux:shadow-card-rest`;

const TODAYS_LOOK: ReportLook = {
  card: PLATED_CARD,
  field:
    "flex-none rounded-shadcn-control border border-field bg-input-fill px-md text-label shadow-raised linux:shadow-none block-pointer-button focus:border-accent aria-invalid:border-danger touch:text-body touch:block-touch-target",
  send: {
    look: "primary",
    class:
      "flex items-center justify-center gap-sm rounded-shadcn-button px-lg text-body font-medium min-block-shadcn-button expanded:self-start macos:shadow-raised desktop:px-md desktop:text-label",
  },
};

const IOS_LOOK: ReportLook = {
  card: "",
  field:
    "flex-none rounded-native-group border-0 bg-transparent px-lg text-native-row-title block-auto min-block-native-row focus-visible:-outline-offset-2 aria-invalid:text-danger",
  send: {
    variant: "primary",
    class: "flex items-center justify-center gap-sm",
  },
};

const WINDOWS_LOOK: ReportLook = {
  card: PLATED_CARD,
  field:
    "flex-none rounded-windows-control border border-windows-stroke border-be-windows-stroke-strong bg-windows-control px-md text-label block-shadcn-control focus:border-be-2 focus:border-be-windows-accent aria-invalid:border-danger",
  send: { variant: "primary", class: "expanded:self-start" },
};

const FLUSH_LOOK: ReportLook = {
  card: "px-none",
  field:
    "flex-none rounded-native-outlined-field border border-native-button-outline-edge bg-transparent px-lg text-body shadow-none block-native-outlined-field focus:border-accent aria-invalid:border-danger",
  send: {
    variant: "primary",
    class: "flex items-center justify-center gap-sm px-lg",
  },
};

const CARD_LOOKS = {
  android: TODAYS_LOOK,
  ios: IOS_LOOK,
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, ReportLook>;

const REPORT_LOOKS = {
  flush: () => FLUSH_LOOK,
  card: (platform) => CARD_LOOKS[platform],
} satisfies Record<ReportRowsLook, (platform: Platform) => ReportLook>;

export function reportLook(
  platform: Platform,
  rowsLook: ReportRowsLook,
): ReportLook {
  return REPORT_LOOKS[rowsLook](platform);
}
