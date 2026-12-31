import { laysOutAgain } from "./lays-out-again";

const ROUNDING_PX = 1;

/** Whether a notice stands as tall as the window lets it, and so may hold more than it shows. */
function fillsItsRoom(notice: HTMLElement): boolean {
  const most = Number.parseFloat(getComputedStyle(notice).maxBlockSize);
  return notice.offsetHeight >= most - ROUNDING_PX;
}

/** Lets only a notice too tall for the window scroll, since a scroll box cuts off the shadow and the focus rings at its edges. */
function scrollIfTall(notice: HTMLElement): boolean {
  return notice.toggleAttribute("data-scrolls", fillsItsRoom(notice));
}

export const scrollsWhenTall = laysOutAgain(scrollIfTall);

/** How tall a notice would stand with no limit on it. */
export function heightWanted(notice: HTMLElement): number {
  return scrollIfTall(notice) ? notice.scrollHeight : notice.offsetHeight;
}
