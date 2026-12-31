import { createRawSnippet } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import FolderRow from "./FolderRow.svelte";

const PHONE = { width: 390, height: 800 } as const;
const SHORT_PLACE = "SD card › Comics";
const LONG_PLACE = `Internal storage › ${"Sample Shelf › ".repeat(3)}Comics`;
const BUTTONS = createRawSnippet(() => ({
  render: () =>
    `<span data-testid="buttons" style="display:flex;flex-shrink:0;inline-size:136px;block-size:40px"></span>`,
}));
const BOOK_COUNT = createRawSnippet(() => ({
  render: () => "<span>214 books</span>",
}));

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function renderFolder(location: string, detail?: typeof BOOK_COUNT) {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  await render(FolderRow, {
    folder: { kind: "linked", name: "Comics", location, isAvailable: true },
    action: BUTTONS,
    detail,
  });
}

function boxOf(selector: string): DOMRect {
  const part = document.querySelector(selector);
  if (part === null) {
    throw new Error(`the folder row drew no ${selector}`);
  }
  return part.getBoundingClientRect();
}

function middleOf(selector: string): number {
  const { y, height } = boxOf(selector);
  return y + height / 2;
}

const ROW = "[data-slot=item]";
const NAME = "[data-slot=item-title]";
const WORDS = "[data-slot=item-content]";
const ICON = "[data-icon=folder]";
const ACTIONS = "[data-testid=buttons]";

test("centres the icon, words and buttons of a two-line folder in its row", async () => {
  await renderFolder(SHORT_PLACE);

  for (const part of [ICON, WORDS, ACTIONS]) {
    await expect
      .poll(() => middleOf(part) - middleOf(ROW), { message: part })
      .toBeCloseTo(0, 1);
  }
});

test.each([
  { lines: "a path on more lines", location: LONG_PLACE, detail: undefined },
  { lines: "a third line", location: SHORT_PLACE, detail: BOOK_COUNT },
])(
  "keeps the icon and buttons beside the name over $lines",
  async ({ location, detail }) => {
    await renderFolder(location, detail);

    await expect.poll(() => middleOf(ICON) - middleOf(NAME)).toBeCloseTo(0, 1);
    expect(boxOf(ACTIONS).y).toBeCloseTo(boxOf(NAME).y, 1);
  },
);
