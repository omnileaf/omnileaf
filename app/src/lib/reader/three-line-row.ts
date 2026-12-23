const THREE_LINES = "three";
const LINES_OF_A_TWO_LINE_ROW = 2;

function linesOf(text: Element): number {
  const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
  return Math.round(text.getBoundingClientRect().height / lineHeight);
}

function marksLines(row: HTMLElement, words: Element): void {
  const lines = Array.from(words.children).reduce(
    (sum, text) => sum + linesOf(text),
    0,
  );
  if (lines > LINES_OF_A_TWO_LINE_ROW) {
    row.dataset.lines = THREE_LINES;
  } else {
    delete row.dataset.lines;
  }
}

/** Material lines a list row's trailing control up with its title once the row holds three lines or more. */
export function marksThreeLines(row: HTMLElement): () => void {
  const words = row.querySelector("[data-switch-words] > *");
  if (words === null) {
    return () => undefined;
  }
  const resizes = new ResizeObserver(() => {
    marksLines(row, words);
  });
  for (const text of words.children) {
    resizes.observe(text);
  }
  return () => {
    resizes.disconnect();
    delete row.dataset.lines;
  };
}
