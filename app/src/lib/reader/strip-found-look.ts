import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import { readerGuideLook } from "./reader-guide-look.ts";

type CardButton =
  { readonly look: "outline" | "primary" } | { readonly variant: "plain" };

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

export function stripFoundLook(
  platform: Platform,
  width: WidthClass,
  isOnPhoneOnItsSide: boolean,
): StripFoundLook {
  if (
    platform !== "android" ||
    !(isOnPhoneOnItsSide || phoneOf(platform, width) === "android")
  ) {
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
