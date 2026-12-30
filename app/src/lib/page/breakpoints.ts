import { MediaQuery, SvelteSet } from "svelte/reactivity";

import type { Platform } from "#lib/ipc/bindings.ts";

import { currentPlatform, isPointer } from "./platform";

export type WidthClass = "compact" | "medium" | "expanded";

export const MEDIUM_QUERY = "(min-width: 600px)";
export const TABLET_QUERY = "(min-width: 600px) and (min-height: 600px)";
/** Asks for the device's own sides too, as the keyboard shortens the window of a tablet that is still one. */
export const ANDROID_TABLET_QUERY =
  "(min-width: 600px) and (min-device-width: 600px) and (min-device-height: 600px)";
export const EXPANDED_QUERY = "(min-width: 840px)";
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

/** Whether a touch screen is wider than an upright phone while its shorter side is still a phone's. */
export function isPhoneOnItsSide(platform: Platform): boolean {
  return !isPointer(platform) && isMedium.current && !isTablet.current;
}

/** The pages open now that keep an iPhone in the phone's form whichever way it is held. */
export const pagesInPhoneForm = new SvelteSet<symbol>();

export function keepsPhoneForm(): boolean {
  return (
    pagesInPhoneForm.size > 0 &&
    currentPlatform() === "ios" &&
    isPhoneOnItsSide("ios")
  );
}

export class WindowWidth {
  readonly #isMedium = new MediaQuery(MEDIUM_QUERY);
  readonly #isExpanded = new MediaQuery(EXPANDED_QUERY);

  get current(): WidthClass {
    if (keepsPhoneForm()) {
      return "compact";
    }
    if (this.#isExpanded.current) {
      return "expanded";
    }
    return this.#isMedium.current ? "medium" : "compact";
  }
}
