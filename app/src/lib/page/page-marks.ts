import type { Attachment } from "svelte/attachments";

type PageMark =
  | "data-holds-grouped-ground"
  | "data-holds-hero-bar"
  | "data-holds-picking"
  | "data-holds-picking-bar";

const holdersOf = new WeakMap<Element, Map<PageMark, number>>();

function hold(target: Element, mark: PageMark): () => void {
  const holders = holdersOf.get(target) ?? new Map<PageMark, number>();
  holdersOf.set(target, holders);
  holders.set(mark, (holders.get(mark) ?? 0) + 1);
  target.setAttribute(mark, "");
  return () => {
    const left = (holders.get(mark) ?? 1) - 1;
    if (left > 0) {
      holders.set(mark, left);
      return;
    }
    holders.delete(mark);
    target.removeAttribute(mark);
  };
}

function marksOwnPage(mark: PageMark): Attachment {
  return (holder) => {
    const page = holder.closest("main");
    return page === null ? undefined : hold(page, mark);
  };
}

export const marksGroupedGround = marksOwnPage("data-holds-grouped-ground");

export const marksHeroBar = marksOwnPage("data-holds-hero-bar");

export const marksPicking = marksOwnPage("data-holds-picking");

const PICKING_BAR = "data-picking-bar";

export const marksPickingBar: Attachment = (bar) => {
  bar.setAttribute(PICKING_BAR, "");
  const releaseRoot =
    bar.closest("main") === null
      ? undefined
      : hold(document.documentElement, "data-holds-picking-bar");
  return () => {
    bar.removeAttribute(PICKING_BAR);
    releaseRoot?.();
  };
};
