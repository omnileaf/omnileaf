import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { book } from "./book-fixture.ts";
import ContinueLink from "./ContinueLink.svelte";

const IPHONE = { width: 320, height: 568 };
const PAGE_GUTTER = "32px";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.removeAttribute("style");
});

async function wordsAt(textScale: number): Promise<HTMLElement> {
  followCorePlatform("ios");
  await page.viewport(IPHONE.width, IPHONE.height);
  document.body.style.margin = "0";
  document.body.style.paddingInline = PAGE_GUTTER;
  document.documentElement.style.setProperty("--text-scale", String(textScale));
  const screen = await render(ContinueLink, {
    book: { ...book(128), kind: "chapter", numbers: { first: 128, last: 128 } },
    class: "inline-full",
    onFind: () => undefined,
  });
  return screen.getByText("Start Chapter 128").element() as HTMLElement;
}

test.each([1, 2])(
  "says the whole name on an iPhone's button at %s times the text",
  async (textScale) => {
    const words = await wordsAt(textScale);

    expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
    expect(words.scrollHeight).toBeLessThanOrEqual(words.clientHeight + 1);
  },
);
