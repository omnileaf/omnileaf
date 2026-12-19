import { getContext, setContext } from "svelte";

const WAITING = Symbol("tooltips waiting");

export function letTooltipsWait(isWaiting: () => boolean): void {
  setContext(WAITING, isWaiting);
}

export function tooltipsWaiting(): () => boolean {
  return getContext<(() => boolean) | undefined>(WAITING) ?? (() => false);
}
