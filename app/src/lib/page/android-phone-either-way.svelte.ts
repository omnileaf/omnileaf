import { MediaQuery } from "svelte/reactivity";

import { MEDIUM_QUERY, PHONE_EITHER_WAY_QUERY } from "./breakpoints.ts";
import { currentPlatform } from "./platform.ts";

/** Whether this window is an Android phone's, whichever way the phone is held, which tablets' and unfolded phones' windows are not. */
export class AndroidPhoneEitherWay {
  readonly #isPhone = new MediaQuery(PHONE_EITHER_WAY_QUERY);
  readonly #isWide = new MediaQuery(MEDIUM_QUERY);
  readonly #platform = currentPlatform();

  get isOn(): boolean {
    return this.#platform === "android" && this.#isPhone.current;
  }

  get isOnItsSide(): boolean {
    return this.isOn && this.#isWide.current;
  }
}
