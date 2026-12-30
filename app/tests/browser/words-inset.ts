import type { Locator } from "@playwright/test";

/** How far the words start and end inside the tile that is their check box. */
export function wordsInsetOf(
  words: Locator,
): Promise<{ start: number; end: number }> {
  return words.evaluate((element) => {
    const tile = element.closest("[role=checkbox]");
    if (tile === null) {
      throw new Error("the words are in no tile that can be picked");
    }
    const range = document.createRange();
    range.selectNodeContents(element);
    const drawn = range.getBoundingClientRect();
    const box = tile.getBoundingClientRect();
    return { start: drawn.left - box.left, end: box.right - drawn.right };
  });
}
