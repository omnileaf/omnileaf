import { getContext, setContext } from "svelte";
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

/** Whether this is an iPhone, whichever way it is held, and not an iPad's window made as small as one. */
export function isIphone(): boolean {
  return currentPlatform() === "ios" && hasPhoneScreen.current;
}

/** Whether a phone is held sideways, which on Android takes a window wider than an upright phone's since the keyboard leaves that one lower than wide too. */
export function isPhoneOnItsSide(platform: Platform): boolean {
  return platform === "ios"
    ? isLowAndWide.current
    : !isPointer(platform) && isMedium.current && !isTablet.current;
}

/** Whether this is an iPad, which its own sides tell in a window of any size. */
export function isIpad(): boolean {
  return currentPlatform() === "ios" && !hasPhoneScreen.current;
}

/** The pages open now that keep an iPhone in the phone's form whichever way it is held. */
export const pagesInPhoneForm = new SvelteSet<symbol>();

/** The pages open now that an Android tablet held upright draws in the phone's form. */
export const pagesInUprightForm = new SvelteSet<symbol>();

/** The pages open now that an Android phone draws in its upright form when it is held on its side. */
export const pagesInTurnedForm = new SvelteSet<symbol>();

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

const isAndroidSizedTablet = new MediaQuery(ANDROID_TABLET_QUERY);

/** Whether this is an Android tablet, held either way, in a window wider than a phone's. */
export function isAndroidTablet(): boolean {
  return currentPlatform() === "android" && isAndroidSizedTablet.current;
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
      return (
        (pagesInUprightForm.size > 0 && isAndroidTabletUpright()) ||
        (pagesInTurnedForm.size > 0 &&
          isMedium.current &&
          hasPhoneScreen.current)
      );
    case "linux":
    case "macos":
    case "windows":
      return false;
  }
}

const HELD_FORM = Symbol("held form");

type HeldForm = "own" | "phone";
type FormMark =
  { readonly "data-own-form"?: true } | { readonly "data-phone-form"?: true };

const FORM_MARKS = {
  own: { "data-own-form": true },
  phone: { "data-phone-form": true },
} satisfies Record<HeldForm, FormMark>;

function holdForm(form: HeldForm): FormMark {
  if (currentPlatform() !== "android") {
    return {};
  }
  setContext(HELD_FORM, form);
  return FORM_MARKS[form];
}

/** Keeps the calling component and all it holds in the form the window's own width gives on Android, where a page alone takes the phone's; its root element needs the mark handed back for the stylesheet to do the same. */
export function keepOwnForm(): FormMark {
  return holdForm("own");
}

/** Draws the calling component and all it holds in the phone's form on Android, however wide the window is; its root element needs the mark handed back for the stylesheet to do the same. */
export function takePhoneForm(): FormMark {
  return holdForm("phone");
}

/** Svelte refuses to look a context up outside a component, where nothing can have held a form. */
function heldForm(): HeldForm | undefined {
  try {
    return getContext<HeldForm | undefined>(HELD_FORM);
  } catch {
    return undefined;
  }
}

/** What marks the root element of something drawn elsewhere in the document, as a dialog is, when the component calling this is inside one that holds a form. */
export function heldFormMark(): FormMark {
  const form = heldForm();
  return form === undefined ? {} : FORM_MARKS[form];
}

export class WindowWidth {
  readonly #isMedium = new MediaQuery(MEDIUM_QUERY);
  readonly #isExpanded = new MediaQuery(EXPANDED_QUERY);
  readonly #form: HeldForm | undefined;

  constructor({ isOwn = heldForm() === "own" }: { isOwn?: boolean } = {}) {
    this.#form = isOwn ? "own" : heldForm();
  }

  /** Whether the phone's form is drawn here in a window wider than a phone's. */
  get isWidePhoneForm(): boolean {
    return (
      this.#isMedium.current &&
      (this.#form === "phone" || (this.#form !== "own" && keepsPhoneForm()))
    );
  }

  get current(): WidthClass {
    if (this.isWidePhoneForm) {
      return "compact";
    }
    if (this.#isExpanded.current) {
      return "expanded";
    }
    return this.#isMedium.current ? "medium" : "compact";
  }
}
