const KEPT_ITEM = "[data-kept]";
const DRAWN_ITEM = `li[aria-posinset]:not(${KEPT_ITEM})`;

/** Whether an element is in an item far from those on the screen, which stays drawn only for having the focus or standing beside what has it. */
export function isInKeptItem(element: Element): boolean {
  return element.closest(KEPT_ITEM) !== null;
}

export function itemsDrawnIn(holder: Element): number {
  return Math.max(
    0,
    ...[...holder.querySelectorAll(DRAWN_ITEM)].map((item) =>
      Number(item.getAttribute("aria-posinset")),
    ),
  );
}
