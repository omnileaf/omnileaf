const CONTROLS = "a[href], button, input";

/** Lets a keyboard reach words that scroll while they don't all fit, unless a control among them already takes it there. */
export function keepScrolledByKeyboard(words: HTMLElement): () => void {
  const update = (): void => {
    const isReached =
      words.scrollHeight <= words.clientHeight ||
      words.querySelector(CONTROLS) !== null;
    if (isReached) {
      words.removeAttribute("tabindex");
    } else {
      words.tabIndex = 0;
    }
  };
  const resizes = new ResizeObserver(update);
  const changes = new MutationObserver(() => {
    resizes.disconnect();
    watch();
  });
  const watch = (): void => {
    for (const part of [words, ...words.children]) {
      resizes.observe(part);
    }
  };
  watch();
  changes.observe(words, { childList: true });
  return () => {
    resizes.disconnect();
    changes.disconnect();
  };
}
