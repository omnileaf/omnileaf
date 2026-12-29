import type {
  ButtonLook,
  ButtonVariant,
} from "#lib/components/ui/button/looks.ts";
import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";

import { EDGE_COLUMN } from "./tap-zones.ts";

type DoneButton =
  { readonly look: ButtonLook } | { readonly variant: ButtonVariant };

export interface ReaderGuideLook {
  readonly overlay: string;
  readonly zone: string;
  readonly offZone: string;
  readonly bottomZone: string;
  readonly stripEndZone: string;
  readonly controlsZone: string;
  readonly edgeZone: string;
  readonly controlsEdgeZone: string;
  readonly name: string;
  readonly sideNames: Readonly<Record<"left" | "right", string>>;
  readonly columnName: string;
  readonly hasBadge: boolean;
  readonly card: string;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly doneButton: DoneButton;
  readonly done: string;
}

const TODAYS_ZONE =
  "border border-dashed border-foreground/60 px-sm pbs-reader-guide-labels text-body font-medium text-foreground expanded:text-group-title";

const TODAYS_ZONE_LOOK = `flex items-start justify-center text-center ${TODAYS_ZONE}`;

const TODAYS_EDGE_ZONE =
  "flex flex-1 items-start justify-center border-e border-dashed border-foreground/60 px-sm pbs-reader-guide-labels text-center text-body font-medium text-foreground last:border-e-0 expanded:text-group-title";

const TODAYS_LOOK: ReaderGuideLook = {
  overlay: "bg-reader-black/40",
  zone: TODAYS_ZONE_LOOK,
  offZone: TODAYS_ZONE_LOOK,
  bottomZone: TODAYS_ZONE_LOOK,
  stripEndZone: `${TODAYS_ZONE_LOOK} items-center`,
  controlsZone: TODAYS_ZONE_LOOK,
  controlsEdgeZone: TODAYS_EDGE_ZONE,
  edgeZone: TODAYS_EDGE_ZONE,
  name: "",
  sideNames: { left: "", right: "" },
  columnName: "",
  hasBadge: true,
  card: "inset-be-reader-guide gap-lg",
  header: "px-lg",
  title: "text-group-title",
  body: "text-body expanded:text-small",
  doneButton: { look: "primary" },
  done: "flex-1 rounded-shadcn-button px-lg font-medium min-block-touch-target expanded:flex-none expanded:text-small expanded:min-block-pointer-button",
};

const EDGELESS_ZONE_LABEL_TYPE =
  "flex justify-center p-lg text-center text-native-tab-label leading-native-tab-label font-native-tab-label tracking-native-tab-label";

const ZONE_LABEL_TYPE = `${EDGELESS_ZONE_LABEL_TYPE} reader-zone-edge`;

const ZONE_LABEL = `${ZONE_LABEL_TYPE} items-center`;

const EDGE_LABEL =
  "flex items-start justify-center px-lg pbs-reader-guide-edge-labels text-center text-body font-medium reader-zone-divider";

const EDGE_TINT = "bg-native-tab-pill/90 text-native-on-tab-pill";
const CONTROLS_TINT = "bg-native-reader-guide-menu-zone text-foreground";

const ANDROID_PHONE_LOOK: ReaderGuideLook = {
  overlay: "",
  zone: `${ZONE_LABEL} ${EDGE_TINT}`,
  offZone: `${EDGELESS_ZONE_LABEL_TYPE} items-center ${CONTROLS_TINT}`,
  bottomZone: `${ZONE_LABEL_TYPE} items-start ${EDGE_TINT}`,
  stripEndZone: `${ZONE_LABEL_TYPE} items-start ${EDGE_TINT}`,
  controlsZone: `${ZONE_LABEL} ${CONTROLS_TINT}`,
  edgeZone: `${EDGE_LABEL} ${EDGE_COLUMN} ${EDGE_TINT}`,
  controlsEdgeZone: `${EDGE_LABEL} flex-1 ${CONTROLS_TINT}`,
  name: "",
  sideNames: { left: "", right: "" },
  columnName: "",
  hasBadge: false,
  card: "inset-be-native-reader-guide-card-end gap-sm border-0",
  header: "gap-sm px-lg",
  title:
    "text-native-group-heading/native-group-heading font-native-group-heading tracking-native-group-heading",
  body: ROW_SUBTITLE_TYPE,
  doneButton: { variant: "plain" },
  done: "ms-auto",
};

const IPHONE_ZONE =
  "relative flex justify-center outline-1 -outline-offset-1 outline-muted outline-dashed min-block-none min-inline-none";
const IPHONE_EDGE = `${IPHONE_ZONE} bg-native-scrim`;

/** The names stand in capsules of their own, so only the zones that turn the page are tinted, and a zone behind the card shows no name. */
const IPHONE_LOOK: ReaderGuideLook = {
  overlay: "isolate",
  zone: `${IPHONE_EDGE} items-center`,
  offZone: "flex justify-center",
  bottomZone: `${IPHONE_EDGE} *:hidden`,
  stripEndZone: `${IPHONE_EDGE} *:hidden`,
  controlsZone: `${IPHONE_ZONE} items-center`,
  edgeZone: `${IPHONE_EDGE} ${EDGE_COLUMN}`,
  controlsEdgeZone: `${IPHONE_ZONE} flex-1 items-center`,
  name: `relative z-1 shrink-0 rounded-native-notice bg-native-menu px-md py-sm text-center ${ROW_SUBTITLE_TYPE} font-semibold text-foreground shadow-native-shadow-glass backdrop-blur-native-glass inline-max max-inline-reader-guide-name min-inline-min`,
  sideNames: {
    left: "absolute inset-s-md inset-bs-lg",
    right: "absolute inset-e-md inset-bs-lg",
  },
  columnName: "inset-bs-reader-guide-labels",
  hasBadge: false,
  card: "inset-be-reader-guide-foot gap-lg rounded-native-group max-block-reader-guide-foot-limit",
  header: "gap-sm overflow-y-auto px-lg min-block-none",
  title:
    "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
  body: ROW_SUBTITLE_TYPE,
  doneButton: { variant: "primary" },
  done: "flex-1 rounded-full text-native-button-large min-block-native-button-large",
};

const ANDROID_PHONE_STRIP_LOOK: ReaderGuideLook = {
  ...ANDROID_PHONE_LOOK,
  card: `${ANDROID_PHONE_LOOK.card} mx-auto max-block-reader-guide-limit max-inline-reader-guide-upright`,
  header: `${ANDROID_PHONE_LOOK.header} overflow-y-auto min-block-none`,
};

const PHONE_LOOKS: Readonly<Record<PhonePlatform, ReaderGuideLook>> = {
  android: ANDROID_PHONE_LOOK,
  ios: IPHONE_LOOK,
};

/** A strip's guide keeps an Android phone's look on a phone on its side, where the wider look's card would run off the top. */
export function stripGuideLook(
  platform: Platform,
  width: WidthClass,
  isOnPhoneOnItsSide: boolean,
): ReaderGuideLook {
  return platform === "android" && isOnPhoneOnItsSide
    ? ANDROID_PHONE_STRIP_LOOK
    : readerGuideLook(platform, width);
}

export function readerGuideLook(
  platform: Platform,
  width: WidthClass,
): ReaderGuideLook {
  const phone = phoneOf(platform, width);
  return phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone];
}
