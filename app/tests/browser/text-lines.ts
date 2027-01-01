import type { Locator } from "@playwright/test";

export interface TextLine {
  readonly words: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Every piece of text in an element, line by line, as it is drawn. */
export function linesOf(element: Locator): Promise<TextLine[]> {
  return element.evaluate((root) => {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const lines: TextLine[] = [];
    while (texts.nextNode() !== null) {
      const text = texts.currentNode;
      if (
        text.textContent?.trim() === "" ||
        text.parentElement?.closest(".sr-only") !== null
      ) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const { left, right, top, bottom } of range.getClientRects()) {
        lines.push({ words: text.textContent ?? "", left, right, top, bottom });
      }
    }
    return lines;
  });
}

export function isCut(element: Locator): Promise<boolean> {
  return element.evaluate((shown) => shown.scrollWidth > shown.clientWidth);
}

/** The pairs of words in an element that are drawn over each other. */
export async function overlappingLines(element: Locator): Promise<string[]> {
  const lines = await linesOf(element);
  return lines.flatMap((line, index) =>
    lines
      .slice(index + 1)
      .filter(
        (other) =>
          line.left < other.right &&
          other.left < line.right &&
          line.top < other.bottom - 1 &&
          other.top < line.bottom - 1,
      )
      .map((other) => `${line.words} over ${other.words}`),
  );
}
