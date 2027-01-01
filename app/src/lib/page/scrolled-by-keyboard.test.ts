import { afterEach, expect, test } from "vitest";

import { keepScrolledByKeyboard } from "./scrolled-by-keyboard";

let stop = (): void => undefined;

function wordsOf(markup: string, height: number): HTMLElement {
  const words = document.createElement("div");
  words.style.overflowY = "auto";
  words.style.blockSize = `${String(height)}px`;
  words.innerHTML = markup;
  document.body.append(words);
  stop = keepScrolledByKeyboard(words);
  return words;
}

const LONG = '<p style="block-size: 200px">Sample words</p>';

afterEach(() => {
  stop();
  document.body.replaceChildren();
});

test("lets a keyboard reach words only while they don't all fit", async () => {
  const words = wordsOf(LONG, 100);
  await expect.poll(() => words.tabIndex).toBe(0);

  words.style.blockSize = "300px";
  await expect.poll(() => words.tabIndex).toBe(-1);
});

test("reaches words that outgrow their room later", async () => {
  const words = wordsOf("<p>Sample words</p>", 100);

  words.insertAdjacentHTML("beforeend", LONG);

  await expect.poll(() => words.tabIndex).toBe(0);
});

test("adds no stop where a control among the words takes one", async () => {
  const words = wordsOf(`${LONG}<button type="button">Sample</button>`, 100);
  const other = wordsOf(LONG, 100);
  await expect.poll(() => other.tabIndex).toBe(0);

  expect(words.hasAttribute("tabindex")).toBe(false);
});
