import { laysOutAgain } from "./lays-out-again";

const WORDS = "[data-info-bar-words]";

function isCrowded(bar: HTMLElement): boolean {
  const words = bar.querySelector<HTMLElement>(WORDS);
  return words !== null && words.scrollWidth > words.clientWidth;
}

function layOut(bar: HTMLElement): void {
  bar.removeAttribute("data-stacked");
  bar.toggleAttribute("data-stacked", isCrowded(bar));
}

export const stacksWhenCrowded = laysOutAgain(layOut);
