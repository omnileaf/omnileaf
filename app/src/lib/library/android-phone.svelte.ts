import { WindowWidth } from "#lib/page/breakpoints.ts";
import type { LookWidth } from "#lib/page/look-width.ts";
import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

export class AndroidPhone {
  readonly #width: LookWidth;
  readonly #platform = currentPlatform();

  constructor(width: LookWidth = new WindowWidth()) {
    this.#width = width;
  }

  get isOn(): boolean {
    return phoneOf(this.#platform, this.#width.current) === "android";
  }
}
