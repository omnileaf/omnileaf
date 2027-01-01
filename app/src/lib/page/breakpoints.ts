import { hasContext, setContext } from "svelte";
import { MediaQuery, SvelteSet } from "svelte/reactivity";

import type { Platform } from "#lib/ipc/bindings.ts";

import { currentPlatform, isPointer } from "./platform";
import { TallWindow } from "./tall-window";

export type WidthClass = "compact" | "medium" | "expanded";

export const MEDIUM_QUERY = "(min-width: 600px)";
export const TABLET_QUERY = "(min-width: 600px) and (min-height: 600px)";
/** Asks for the device's own sides too, as the keyboard shortens the window of a tablet that is still one. */
export const ANDROID_TABLET_QUERY =
  "(min-width: 600px) and (min-device-width: 600px) and (min-device-height: 600px)";
const UPRIGHT_ANDROID_TABLET_QUERY = `${ANDROID_TABLET_QUERY} and (max-width: 839.98px)`;
export const EXPANDED_QUERY = "(min-width: 840px)";
export const LARGE_QUERY = "(min-width: 1200px)";
export const MAC_INSPECTOR_QUERY = "(min-width: 1000px)";
export const COMPACT_SIDE_QUERY =
  "(max-width: 599.98px), (max-height: 599.98px)";
/** A phone's window whichever way it is held, where a low window counts only on a phone's screen since the keyboard lowers a tablet's too. */
export const PHONE_EITHER_WAY_QUERY = [
  "(max-width: 599.98px)",
  "(max-height: 599.98px) and (max-device-width: 599.98px)",
  "(max-height: 599.98px) and (max-device-height: 599.98px)",
].join(", ");
export const PHONE_SCREEN_QUERY =
  "(max-device-width: 599.98px), (max-device-height: 599.98px)";
export const FINE_POINTER_QUERY = "(any-pointer: fine)";
export const NARROW_POINTER_QUERY = "(hover: hover) and (max-width: 839.98px)";
export const WINDOWS_PANE_WIDTH = 1008;
const WINDOWS_COMPACT_PANE_QUERY = `(width < ${String(WINDOWS_PANE_WIDTH)}px) and ((width >= 840px) or (hover: hover))`;

export function paneFoldQuery(platform: Platform): string {
  return platform === "windows"
    ? WINDOWS_COMPACT_PANE_QUERY
    : NARROW_POINTER_QUERY;
}

const isMedium = new MediaQuery(MEDIUM_QUERY);
const isTablet = new MediaQuery(TABLET_QUERY);
const isLowAndWide = new MediaQuery(
  "(orientation: landscape) and (max-height: 599.98px)",
);
/** Asks for the device's own sides, as an iPad's window can be made as low as a turned iPhone. */
const hasPhoneScreen = new MediaQuery(PHONE_SCREEN_QUERY);

/** Whether a phone is held sideways, which on Android takes a window wider than an upright phone's since the keyboard leaves that one lower than wide too. */
export function isPhoneOnItsSide(platform: Platform): boolean {
  return platform === "ios"
    ? isLowAndWide.current
    : !isPointer(platform) && isMedium.current && !isTablet.current;
}

/** The pages open now that keep an iPhone in the phone's form whichever way it is held. */
export const pagesInPhoneForm = new SvelteSet<symbol>();

/** The pages open now that an Android tablet held upright draws in the phone's form. */
export const pagesInUprightForm = new SvelteSet<symbol>();

const isUprightTablet = new MediaQuery(UPRIGHT_ANDROID_TABLET_QUERY);

let tallWindow: TallWindow | undefined;

/** Whether an Android tablet, or a phone unfolded to one, is held upright in a window tall enough to be used as one, whatever the keyboard takes from it. */
export function isAndroidTabletUpright(): boolean {
  if (currentPlatform() !== "android") {
    return false;
  }
  tallWindow ??= new TallWindow();
  return isUprightTablet.current && tallWindow.current;
}

export function keepsPhoneForm(): boolean {
  switch (currentPlatform()) {
    case "ios":
      return (
        pagesInPhoneForm.size > 0 &&
        isMedium.current &&
        hasPhoneScreen.current &&
        isPhoneOnItsSide("ios")
      );
    case "android":
      return pagesInUprightForm.size > 0 && isAndroidTabletUpright();
    case "linux":
    case "macos":
    case "windows":
      return false;
  }
}

const OWN_FORM = Symbol("own form");

/** Keeps the calling component and all it holds in the form the window's own width gives on Android, where a page alone takes the phone's; its root element needs the mark handed back for the stylesheet to do the same. */
export function keepOwnForm(): { readonly "data-own-form"?: true } {
  if (currentPlatform() !== "android") {
    return {};
  }
  setContext(OWN_FORM, true);
  return { "data-own-form": true };
}

/** Svelte refuses to look a context up outside a component, where nothing can have kept its own form. */
function hasOwnForm(): boolean {
  try {
    return hasContext(OWN_FORM);
  } catch {
    return false;
  }
}

/** What marks the root element of something drawn elsewhere in the document, as a dialog is, when the component calling this is inside one that keeps its own form. */
export function ownFormMark(): { readonly "data-own-form"?: true } {
  return hasOwnForm() ? { "data-own-form": true } : {};
}

export class WindowWidth {
  readonly #isMedium = new MediaQuery(MEDIUM_QUERY);
  readonly #isExpanded = new MediaQuery(EXPANDED_QUERY);
  readonly #hasOwnForm: boolean;

  constructor({ isOwn = hasOwnForm() }: { isOwn?: boolean } = {}) {
    this.#hasOwnForm = isOwn;
  }

  get current(): WidthClass {
    if (!this.#hasOwnForm && keepsPhoneForm()) {
      return "compact";
    }
    if (this.#isExpanded.current) {
      return "expanded";
    }
    return this.#isMedium.current ? "medium" : "compact";
  }
}
