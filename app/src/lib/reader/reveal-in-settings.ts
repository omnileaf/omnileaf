/** Scrolls the reading settings only as far as it takes to bring `element` into view, or to its middle when it's out of view and `alignment` says so. */
export function revealInSettings(
  element: HTMLElement | null | undefined,
  alignment: "center" | "nearest",
): void {
  const scroller = element?.closest<HTMLElement>(".overflow-y-auto");
  if (!element || !scroller) {
    return;
  }
  const control = element.getBoundingClientRect();
  const viewport = scroller.getBoundingClientRect();
  const margin = Number.parseFloat(
    getComputedStyle(element).scrollMarginBlockEnd,
  );
  const above = control.top - viewport.top;
  const below = control.bottom + margin - viewport.bottom;
  if (above >= 0 && below <= 0) {
    return;
  }
  scroller.scrollTop +=
    alignment === "center"
      ? (above + below - margin) / 2
      : above < 0
        ? above
        : below;
}
