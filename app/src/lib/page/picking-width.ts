import {
  isAndroidTablet,
  type WidthClass,
  WindowWidth,
} from "./breakpoints.ts";
import type { LookWidth } from "./look-width.ts";

/** The width that picking is drawn for: an Android tablet, held either way, picks with the phone's bars and frames on a page that keeps its own form. */
export class PickingWidth implements LookWidth {
  readonly #window = new WindowWidth();

  get current(): WidthClass {
    return isAndroidTablet() ? "compact" : this.#window.current;
  }
}
