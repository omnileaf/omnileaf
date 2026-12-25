import { cn } from "#lib/components/cn.ts";
import { variantClasses } from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { type PhonePlatform, phoneOf } from "#lib/page/platform.ts";

import { READER_BUTTON, READER_GLASS } from "./reader-bar.ts";

export interface AutoScrollLook {
  readonly place: string;
  readonly tucked: string | null;
  readonly bar: string;
  readonly leadsWithToggle: boolean;
  readonly toggle: string;
  readonly readout: string;
  readonly readoutButton: string | null;
  readonly caption: string;
  readonly state: string;
  readonly actions: string;
  readonly hasSpeedButtons: boolean;
  readonly speedButton: string;
  readonly stopButton: string;
  readonly hasKitIcons: boolean;
  readonly role: "region" | "toolbar";
}

const GLASS_LOOK: AutoScrollLook = {
  place:
    "absolute inset-s-reader-bar-start inset-e-reader-bar-end inset-be-reader-bar-bottom expanded:inset-x-reader-dock-side expanded:inset-be-lg expanded:mx-auto expanded:max-inline-reader-auto-bar",
  tucked: null,
  bar: cn(
    READER_GLASS,
    "grid grid-cols-auto-scroll items-center gap-sm px-md py-sm",
  ),
  leadsWithToggle: false,
  toggle:
    "flex items-center justify-center rounded-full bg-foreground text-background block-touch-target inline-touch-target focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  readout: "flex flex-col",
  readoutButton: null,
  caption: "text-caption text-muted",
  state: "text-small font-semibold",
  actions: "flex items-center justify-end gap-xs",
  hasSpeedButtons: true,
  speedButton: READER_BUTTON,
  stopButton: READER_BUTTON,
  hasKitIcons: false,
  role: "region",
};

const FLOATING_TOOLBAR_LOOK: AutoScrollLook = {
  place:
    "absolute inset-s-reader-side-start inset-e-reader-side-end inset-be-reader-auto-bar-bottom motion-reader:transition-[opacity,translate,visibility] motion-reader:duration-fade motion-reader:ease-out",
  tucked: "pointer-events-none invisible translate-y-md opacity-0",
  bar: "flex items-center gap-md rounded-full bg-native-top-bar-scrolled p-sm text-foreground shadow-native-toolbar-lift",
  leadsWithToggle: true,
  toggle: cn(
    variantClasses("primary", "regular", true, "android"),
    "rounded-full block-native-target inline-native-target",
  ),
  readout: "relative flex min-inline-none flex-1 flex-col",
  readoutButton:
    "absolute inset-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  caption: "text-caption font-medium text-muted",
  state: "text-body font-medium",
  actions: "flex shrink-0 items-center",
  hasSpeedButtons: false,
  speedButton: "",
  stopButton: cn(
    variantClasses("plain", "regular", true, "android"),
    "rounded-full text-foreground block-native-target inline-native-target",
  ),
  hasKitIcons: true,
  role: "toolbar",
};

const PHONE_LOOKS = {
  android: FLOATING_TOOLBAR_LOOK,
  ios: GLASS_LOOK,
} satisfies Record<PhonePlatform, AutoScrollLook>;

export function autoScrollLook(
  platform: Platform,
  width: WidthClass,
): AutoScrollLook {
  const phone = phoneOf(platform, width);
  return phone === undefined ? GLASS_LOOK : PHONE_LOOKS[phone];
}
