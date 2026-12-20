export function lineCountOf(words: HTMLElement): number {
  return [...words.children].reduce((lines, part) => {
    const lineHeight = Number.parseFloat(getComputedStyle(part).lineHeight);
    return lines + Math.round(part.getBoundingClientRect().height / lineHeight);
  }, 0);
}

export function watchLineCount(
  words: HTMLElement,
  onCount: (lines: number) => void,
): () => void {
  const observer = new ResizeObserver(() => {
    onCount(lineCountOf(words));
  });
  observer.observe(words);
  return () => {
    observer.disconnect();
  };
}
