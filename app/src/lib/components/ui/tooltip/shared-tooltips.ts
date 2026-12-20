import { getContext, setContext } from "svelte";

const SHARED = Symbol("shared tooltips");

export function shareTooltips(): void {
  setContext(SHARED, true);
}

export function areTooltipsShared(): boolean {
  return getContext<boolean | undefined>(SHARED) === true;
}
