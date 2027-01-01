import type { Locator } from "@playwright/test";

/** Where an element's words start, whatever room is kept before them. */
export async function textStart(words: Locator): Promise<number> {
  return words.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return text.getBoundingClientRect().left;
  });
}
