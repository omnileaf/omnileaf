import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import { type CardButton, readerGuideLook } from "./reader-guide-look.ts";

export interface StripFoundLook {
  readonly hasBadge: boolean;
  readonly card: string;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly footer: string;
  readonly change: CardButton;
  readonly done: CardButton;
  readonly button: string;
}

const TODAYS_LOOK: StripFoundLook = {
  hasBadge: true,
  card: "inset-be-reader-guide gap-lg",
  header: "px-lg",
  title: "text-group-title",
  body: "text-body expanded:text-small",
  footer: "gap-sm expanded:justify-end",
  change: { look: "outline" },
  done: { look: "primary" },
  button:
    "flex-1 rounded-shadcn-button px-lg font-medium min-block-touch-target expanded:flex-none expanded:text-small expanded:min-block-pointer-button",
};

const IPHONE_GUIDE = readerGuideLook("ios", "compact");

const IPHONE_LOOK: StripFoundLook = {
  hasBadge: false,
  card: "inset-be-reader-guide-foot gap-lg rounded-native-group max-block-reader-guide-foot-limit",
  header: "gap-sm overflow-y-auto px-lg min-block-none",
  title: IPHONE_GUIDE.title,
  body: IPHONE_GUIDE.body,
  footer: "shrink-0 flex-wrap gap-sm",
  change: { variant: "secondary" },
  done: IPHONE_GUIDE.doneButton,
  button: `${IPHONE_GUIDE.done} whitespace-nowrap`,
};

const IPAD_LOOK: StripFoundLook = {
  ...IPHONE_LOOK,
  card: `${IPHONE_LOOK.card} mx-auto max-inline-reader-guide-wide`,
};

export function stripFoundLook(
  platform: Platform,
  width: WidthClass,
  isOnPhoneOnItsSide: boolean,
): StripFoundLook {
  const phone = phoneOf(platform, width);
  if (platform === "ios") {
    return phone === "ios" ? IPHONE_LOOK : IPAD_LOOK;
  }
  if (platform !== "android" || !(isOnPhoneOnItsSide || phone === "android")) {
    return TODAYS_LOOK;
  }
  const guide = readerGuideLook(platform, width, isOnPhoneOnItsSide);
  return {
    hasBadge: guide.hasBadge,
    card: guide.card,
    header: isOnPhoneOnItsSide
      ? "overflow-y-auto px-lg min-block-none"
      : "px-lg",
    title: guide.title,
    body: guide.body,
    footer: "justify-end gap-sm",
    change: { variant: "plain" },
    done: { variant: "plain" },
    button: "",
  };
}
