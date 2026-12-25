/** How far a tab row scrolls sideways to show all of `tab`, rounded outward because browsers snap a scroll offset to whole pixels. */
export function stepIntoView(within: HTMLElement, tab: HTMLElement): number {
  const shown = within.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  if (box.left < shown.left) {
    return Math.floor(box.left - shown.left);
  }
  return Math.max(0, Math.ceil(box.right - shown.right));
}
