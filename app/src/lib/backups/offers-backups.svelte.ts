import { MediaQuery } from "svelte/reactivity";

import { PHONE_EITHER_WAY_QUERY } from "#lib/page/breakpoints.ts";
import { currentPlatform } from "#lib/page/platform.ts";

/** Whether this window has backups, which Android phones do whichever way they are held and tablets do not yet. */
export class OffersBackups {
  readonly #isPhone = new MediaQuery(PHONE_EITHER_WAY_QUERY);
  readonly #platform = currentPlatform();

  get isOn(): boolean {
    return this.#platform === "android" && this.#isPhone.current;
  }
}
