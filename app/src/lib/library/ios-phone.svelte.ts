import { lookWidth } from "#lib/page/look-width.ts";
import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

export class IosPhone {
  readonly #width = lookWidth();
  readonly #platform = currentPlatform();

  get isOn(): boolean {
    return phoneOf(this.#platform, this.#width.current) === "ios";
  }
}
