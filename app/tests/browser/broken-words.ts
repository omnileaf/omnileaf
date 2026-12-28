import type { Locator } from "@playwright/test";

/** The words of a part that a line break runs through the middle of. */
export async function brokenWords(part: Locator): Promise<string[]> {
  return part.evaluate((element) => {
    const broken: string[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode() !== null) {
      const text = texts.currentNode;
      for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const lines = new Set(
          [...range.getClientRects()].map((line) => Math.round(line.top)),
        );
        if (lines.size > 1) {
          broken.push(word[0]);
        }
      }
    }
    return broken;
  });
}
