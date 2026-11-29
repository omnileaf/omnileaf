const THREE_LINES = "three";

function marksLines(row: HTMLElement): void {
  const fitsTwoLines =
    row.getBoundingClientRect().height <=
    Number.parseFloat(getComputedStyle(row).minHeight) + 1;
  if (fitsTwoLines) {
    delete row.dataset.lines;
  } else {
    row.dataset.lines = THREE_LINES;
  }
}

/** Material lines a list row's trailing control up with its title once the row holds three lines or more. */
export function marksThreeLines(row: HTMLElement): () => void {
  const resizes = new ResizeObserver(() => {
    marksLines(row);
  });
  resizes.observe(row);
  return () => {
    resizes.disconnect();
    delete row.dataset.lines;
  };
}
