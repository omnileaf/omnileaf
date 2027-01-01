import { type WidthClass, WindowWidth } from "./breakpoints.ts";
import type { LookWidth } from "./look-width.ts";
import { currentPlatform } from "./platform.ts";

/** The width that picking is drawn for: Android picks with the upright phone's bars and frames in every window, on a page that keeps its own form. */
export class PickingWidth implements LookWidth {
  readonly #window = new WindowWidth();

  get current(): WidthClass {
    return currentPlatform() === "android" ? "compact" : this.#window.current;
  }
}
