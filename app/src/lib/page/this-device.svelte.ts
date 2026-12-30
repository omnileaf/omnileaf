import { MediaQuery } from "svelte/reactivity";

import { appleDeviceOf } from "#lib/library/folder-location.ts";

import { PHONE_SCREEN_QUERY, WindowWidth } from "./breakpoints";
import { currentPlatform, isPhone, isPointer } from "./platform";
import type { Message } from "./wording";

export type DeviceWord = "phone" | "tablet" | "computer";

/** What to call the device in words, whose window can be as wide as a tablet's on a phone and as narrow as a phone's on a tablet. */
export class ThisDevice {
  readonly #platform = currentPlatform();
  readonly #width = new WindowWidth();
  readonly #hasPhoneScreen = new MediaQuery(PHONE_SCREEN_QUERY);

  get word(): DeviceWord {
    if (isPointer(this.#platform)) {
      return "computer";
    }
    return this.#isPhone ? "phone" : "tablet";
  }

  get #isPhone(): boolean {
    return this.#platform === "android"
      ? this.#hasPhoneScreen.current
      : appleDeviceOf(navigator.userAgent) === "iphone" ||
          isPhone(this.#platform, this.#width.current);
  }
}

/** Words that call the device a phone, except on a tablet, which has its own. */
export function phoneOrTablet(onPhones: Message, onTablets: Message): string {
  return new ThisDevice().word === "tablet" ? onTablets() : onPhones();
}
