/** How many of a row's items, from its first on, have room side by side. */
export function countThatFit(
  room: number,
  widths: readonly number[],
  gap: number,
): number {
  let taken = -gap;
  const firstWithoutRoom = widths.findIndex((width) => {
    taken += gap + width;
    return taken > room;
  });
  return firstWithoutRoom === -1 ? widths.length : firstWithoutRoom;
}

/** Reports how many of a row's children fit it, now and whenever the row or a child changes size. */
export function reportsLeadingThatFit(
  onCount: (count: number) => void,
): (row: HTMLElement) => () => void {
  return (row) => {
    const children = [...row.children];
    const report = (): void => {
      onCount(
        countThatFit(
          row.getBoundingClientRect().width,
          children.map((child) => child.getBoundingClientRect().width),
          Number.parseFloat(getComputedStyle(row).columnGap) || 0,
        ),
      );
    };
    const sizes = new ResizeObserver(report);
    for (const sized of [row, ...children]) {
      sizes.observe(sized);
    }
    report();
    return () => {
      sizes.disconnect();
    };
  };
}
