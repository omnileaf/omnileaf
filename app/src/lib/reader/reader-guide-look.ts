import type {
  ButtonLook,
  ButtonVariant,
} from "#lib/components/ui/button/looks.ts";
import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";

import { EDGE_COLUMN } from "./tap-zones.ts";

export type CardButton =
  { readonly look: ButtonLook } | { readonly variant: ButtonVariant };

export type GuideNamePlace = "top" | "left" | "middle" | "right" | "alone";

export type GuideNamesStart = "columns" | "rows" | "middle";

/** Names that stand in a column of their own over the zones, so the card under them can never cover one. */
export interface GuideNamesLook {
  readonly column: string;
  readonly room: Readonly<Record<GuideNamesStart, string>>;
  readonly list: Readonly<Record<GuideNamesStart, string>>;
  readonly name: string;
  readonly places: Readonly<Record<GuideNamePlace, string>>;
  readonly gap: string;
}

export interface ReaderGuideLook {
  readonly place: string;
  readonly overlay: string;
  readonly zone: string;
  readonly offZone: string;
  readonly bottomZone: string;
  readonly stripEndZone: string;
  readonly controlsZone: string;
  readonly edgeZone: string;
  readonly controlsEdgeZone: string;
  readonly names: GuideNamesLook | undefined;
  readonly hasBadge: boolean;
  readonly card: string;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly footer: string;
  readonly doneButton: CardButton;
  readonly done: string;
}

const TODAYS_ZONE =
  "border border-dashed border-foreground/60 px-sm pbs-reader-guide-labels text-body font-medium text-foreground expanded:text-group-title";

const TODAYS_ZONE_LOOK = `flex items-start justify-center text-center ${TODAYS_ZONE}`;

const TODAYS_EDGE_ZONE =
  "flex flex-1 items-start justify-center border-e border-dashed border-foreground/60 px-sm pbs-reader-guide-labels text-center text-body font-medium text-foreground last:border-e-0 expanded:text-group-title";

const OVER_THE_PAGE =
  "absolute inset-s-reader-side-start inset-e-reader-side-end";

const TODAYS_LOOK: ReaderGuideLook = {
  place: OVER_THE_PAGE,
  overlay: "bg-reader-black/40",
  zone: TODAYS_ZONE_LOOK,
  offZone: TODAYS_ZONE_LOOK,
  bottomZone: TODAYS_ZONE_LOOK,
  stripEndZone: `${TODAYS_ZONE_LOOK} items-center`,
  controlsZone: TODAYS_ZONE_LOOK,
  controlsEdgeZone: TODAYS_EDGE_ZONE,
  edgeZone: TODAYS_EDGE_ZONE,
  names: undefined,
  footer: "",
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
  place: OVER_THE_PAGE,
  overlay: "",
  zone: `${ZONE_LABEL} ${EDGE_TINT}`,
  offZone: `${EDGELESS_ZONE_LABEL_TYPE} items-center ${CONTROLS_TINT}`,
  bottomZone: `${ZONE_LABEL_TYPE} items-start ${EDGE_TINT}`,
  stripEndZone: `${ZONE_LABEL_TYPE} items-start ${EDGE_TINT}`,
  controlsZone: `${ZONE_LABEL} ${CONTROLS_TINT}`,
  edgeZone: `${EDGE_LABEL} ${EDGE_COLUMN} ${EDGE_TINT}`,
  controlsEdgeZone: `${EDGE_LABEL} flex-1 ${CONTROLS_TINT}`,
  names: undefined,
  footer: "",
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
  "outline-1 -outline-offset-1 outline-muted outline-dashed min-block-none min-inline-none";
const IPHONE_EDGE = `${IPHONE_ZONE} bg-native-scrim`;

const NAMES = "grid shrink-999 grid-guide-names content-between gap-xs";

/** Room is given up around the names first and by the card's words next, so neither a name nor Got it leaves a small screen at large text. */
const IPHONE_NAMES: GuideNamesLook = {
  column:
    "pointer-events-none absolute inset-none flex flex-col ps-reader-edge-start pe-reader-edge-end pbs-reader-guide-names pbe-reader-guide-foot",
  room: {
    columns: "shrink-999 basis-reader-guide-room-columns",
    rows: "shrink-999 basis-reader-guide-room-rows",
    middle: "shrink-999 basis-reader-guide-room-middle",
  },
  list: {
    columns: `${NAMES} basis-reader-guide-names-columns`,
    rows: `${NAMES} basis-reader-guide-names-rows`,
    middle: "grid shrink-0",
  },
  name: `rounded-native-notice bg-native-menu px-md py-sm text-center text-balance ${ROW_SUBTITLE_TYPE} font-semibold wrap-break-word text-foreground shadow-native-shadow-glass backdrop-blur-native-glass`,
  places: {
    top: "order-1 col-span-full justify-self-center",
    left: "order-2 self-start justify-self-start",
    right: "order-3 self-start justify-self-end landscape:order-4",
    middle:
      "order-4 col-span-full justify-self-center landscape:order-3 landscape:col-span-1 landscape:self-start",
    alone: "order-4 col-span-full justify-self-center",
  },
  gap: "grow min-block-sm",
};

/** The names stand in capsules of their own, so only the zones that turn the page are tinted, and a zone behind the card shows no name. */
const IPHONE_LOOK: ReaderGuideLook = {
  place: "pointer-events-auto mx-xs min-block-none",
  overlay: "",
  zone: IPHONE_EDGE,
  offZone: "",
  bottomZone: IPHONE_EDGE,
  stripEndZone: IPHONE_EDGE,
  controlsZone: IPHONE_ZONE,
  edgeZone: `${IPHONE_EDGE} ${EDGE_COLUMN}`,
  controlsEdgeZone: `${IPHONE_ZONE} flex-1`,
  names: IPHONE_NAMES,
  hasBadge: false,
  card: "gap-lg rounded-native-group landscape:flex-row landscape:gap-none",
  header:
    "gap-sm overflow-y-auto px-lg min-block-none landscape:flex-1 landscape:pe-none",
  title:
    "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
  body: ROW_SUBTITLE_TYPE,
  footer: "shrink-0",
  doneButton: { variant: "primary" },
  done: "flex-1 rounded-full text-native-button-large min-block-native-button-large",
};

/** A tablet has the height for the button under the words however it is held, so its card stays one narrow column. */
const IPAD_LOOK: ReaderGuideLook = {
  ...IPHONE_LOOK,
  place:
    "pointer-events-auto mx-auto inline-full max-inline-reader-guide-wide min-block-none",
  card: "gap-lg rounded-native-group",
  header: "gap-sm overflow-y-auto px-lg min-block-none",
};

const ANDROID_PHONE_ON_ITS_SIDE_LOOK: ReaderGuideLook = {
  ...ANDROID_PHONE_LOOK,
  card: `${ANDROID_PHONE_LOOK.card} mx-auto max-block-reader-guide-limit max-inline-reader-guide-upright`,
  header: `${ANDROID_PHONE_LOOK.header} overflow-y-auto min-block-none`,
};

const PHONE_LOOKS: Readonly<Record<PhonePlatform, ReaderGuideLook>> = {
  android: ANDROID_PHONE_LOOK,
  ios: IPHONE_LOOK,
};

/** The guide keeps an Android phone's look on a phone on its side, where the wider look's card would run off the top. */
export function readerGuideLook(
  platform: Platform,
  width: WidthClass,
  isOnPhoneOnItsSide = false,
): ReaderGuideLook {
  if (platform === "android" && isOnPhoneOnItsSide) {
    return ANDROID_PHONE_ON_ITS_SIDE_LOOK;
  }
  const phone = phoneOf(platform, width);
  if (phone !== undefined) {
    return PHONE_LOOKS[phone];
  }
  return platform === "ios" ? IPAD_LOOK : TODAYS_LOOK;
}
