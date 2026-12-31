import { getContext, setContext } from "svelte";

import { type WidthClass, WindowWidth } from "./breakpoints.ts";

export interface LookWidth {
  readonly current: WidthClass;
  readonly isWidePhoneForm?: boolean;
}

const LOOK_WIDTH = Symbol("look width");

/** Has everything inside the calling component draw itself for this width instead of the window's. */
export function drawForWidth(width: LookWidth): void {
  setContext(LOOK_WIDTH, width);
}

export function lookWidth(): LookWidth {
  return getContext<LookWidth | undefined>(LOOK_WIDTH) ?? new WindowWidth();
}
