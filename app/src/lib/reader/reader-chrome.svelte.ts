import { createContext } from "svelte";
import { MediaQuery } from "svelte/reactivity";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import {
  ANDROID_TABLET_QUERY,
  isPhoneOnItsSide,
  WindowWidth,
  type WidthClass,
} from "#lib/page/breakpoints.ts";
import type { LookWidth } from "#lib/page/look-width.ts";
import { isPhone, phoneOf, type PhonePlatform } from "#lib/page/platform.ts";

import { floatsReaderBars, spansReaderBars } from "./reader-bar.ts";
import { usesCommandBar } from "./windows-reader-bar.ts";

export class ReaderChrome {
  readonly #width = new WindowWidth();
  readonly #isAndroidTablet = new MediaQuery(ANDROID_TABLET_QUERY);

  constructor(readonly platform: Platform) {}

  /** The width the reader is drawn for, which on an Android tablet is a phone's. */
  get width(): WidthClass {
    return this.isOnAndroidTablet ? "compact" : this.#width.current;
  }

  /** The window's own width, for what follows its size and not the look, such as where a tap turns the page. */
  get windowWidth(): WidthClass {
    return this.#width.current;
  }

  /** The width the settings are drawn for, which on an iPad is a phone's. */
  get settingsWidth(): WidthClass {
    return this.isOnIpad ? "compact" : this.width;
  }

  get settingsLookWidth(): LookWidth {
    const readWidth = (): WidthClass => this.settingsWidth;
    return {
      get current() {
        return readWidth();
      },
    };
  }

  get lookWidth(): LookWidth {
    const readWidth = (): WidthClass => this.width;
    return {
      get current() {
        return readWidth();
      },
    };
  }

  get isOnAndroidTablet(): boolean {
    return this.platform === "android" && this.#isAndroidTablet.current;
  }

  get isOnPhone(): boolean {
    return isPhone(this.platform, this.width);
  }

  /** The phone whose movement the pages follow, which on Android is the same at every width. */
  get movesLike(): PhonePlatform | undefined {
    return this.platform === "android"
      ? "android"
      : phoneOf(this.platform, this.width);
  }

  get isOnPhoneOnItsSide(): boolean {
    return !this.isOnAndroidTablet && isPhoneOnItsSide(this.platform);
  }

  get floats(): boolean {
    return floatsReaderBars(this.platform);
  }

  get isOnIpad(): boolean {
    return this.floats && !this.isOnPhone;
  }

  get hasKitIcons(): boolean {
    return this.isOnPhone || this.floats;
  }

  get isCommandBar(): boolean {
    return usesCommandBar(this.platform);
  }

  get usesSettingsDrawer(): boolean {
    return (
      !this.isOnAndroidTablet && this.width !== "expanded" && !this.isCommandBar
    );
  }

  /** Whether open settings stand beside the page in a window too short to repeat their choices in the bottom bar. */
  get settingsReplaceQuickOnes(): boolean {
    return this.isOnPhoneOnItsSide && !this.usesSettingsDrawer;
  }

  get hasCompactCommandBar(): boolean {
    return this.isCommandBar && this.width === "compact";
  }

  get spans(): boolean {
    return spansReaderBars(this.platform, this.width);
  }

  get hasSolidBars(): boolean {
    return solidReaderBars.isOn;
  }
}

export const [getReaderChrome, setReaderChrome] = createContext<ReaderChrome>();
