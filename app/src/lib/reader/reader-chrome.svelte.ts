import { createContext } from "svelte";
import { MediaQuery } from "svelte/reactivity";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import {
  TABLET_QUERY,
  WindowWidth,
  type WidthClass,
} from "#lib/page/breakpoints.ts";
import { isPhone, isPointer } from "#lib/page/platform.ts";

import { floatsReaderBars, spansReaderBars } from "./reader-bar.ts";
import { usesCommandBar } from "./windows-reader-bar.ts";

export class ReaderChrome {
  readonly #width = new WindowWidth();
  readonly #isTablet = new MediaQuery(TABLET_QUERY);

  constructor(readonly platform: Platform) {}

  get width(): WidthClass {
    return this.#width.current;
  }

  get isOnPhone(): boolean {
    return isPhone(this.platform, this.width);
  }

  get isOnPhoneOnItsSide(): boolean {
    return (
      !isPointer(this.platform) &&
      this.width !== "compact" &&
      !this.#isTablet.current
    );
  }

  get floats(): boolean {
    return floatsReaderBars(this.platform, this.width);
  }

  get isCommandBar(): boolean {
    return usesCommandBar(this.platform);
  }

  get usesSettingsDrawer(): boolean {
    return this.width !== "expanded" && !this.isCommandBar;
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
