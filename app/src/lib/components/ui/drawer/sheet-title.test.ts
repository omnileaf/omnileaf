import type { ComponentProps } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";

import SheetHeadHarness from "./SheetHeadHarness.svelte";

type Head = ComponentProps<typeof SheetHeadHarness>;

const NARROW = { width: 320, height: 693 };
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const LARGEST_TEXT = "2";
const HALF_PIXEL = 0.5;
const ROUNDING_PX = 1;

const HEADERS: readonly [string, Head][] = [
  [
    "the light",
    {
      header: {
        title: m.reader_light_title(),
        doneLabel: m.reader_settings_done(),
        onDone: () => undefined,
      },
    },
  ],
  [
    "a jump to a book",
    {
      header: {
        title: m.reader_jump_to_book(),
        subtitle: "Harbour Lights of the North, 14 books",
        doneLabel: m.reader_settings_done(),
        onDone: () => undefined,
      },
    },
  ],
];

function bar(title: string, actionLabel?: string, description?: string): Head {
  return {
    bar: {
      title,
      closeLabel: m.library_close(),
      onClose: () => undefined,
      ...(actionLabel !== undefined && { actionLabel }),
      ...(description !== undefined && { description }),
    },
  };
}

const BARS: readonly [string, Head][] = [
  [
    "the categories",
    bar(
      m.library_categories(),
      m.library_categories_edit_short(),
      m.library_categories_every_tab(),
    ),
  ],
  ["sorting", bar(m.library_filter_and_sort(), m.library_reset())],
  [
    "a series' categories",
    bar(m.library_labels_title(), m.library_labels_done()),
  ],
  ["the view options", bar(m.library_view_options())],
  ["needs attention", bar(m.attention_title())],
  ["the series' details", bar(m.series_edit_details(), m.edit_details_save())],
];

async function headOn(
  platform: Platform,
  viewport: typeof PHONE,
  head: Head,
): Promise<HTMLElement> {
  await page.viewport(viewport.width, viewport.height);
  document.body.style.margin = "0";
  followCorePlatform(platform);
  const screen = await render(SheetHeadHarness, head);
  const row = screen.container.querySelector<HTMLElement>(":scope > div");
  if (row === null) {
    throw new Error("the sheet drew no header");
  }
  await animationFramePassed();
  return row;
}

function animationFramePassed(): Promise<unknown> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

function titleOf(row: HTMLElement): HTMLElement {
  const title = row.querySelector<HTMLElement>("h2");
  if (title === null) {
    throw new Error("the header drew no title");
  }
  return title;
}

function lastButtonOf(row: HTMLElement): DOMRect {
  const button = [...row.querySelectorAll("button")].at(-1);
  if (button === undefined) {
    throw new Error("the header drew no button");
  }
  return button.getBoundingClientRect();
}

function roomAfterButton(row: HTMLElement): number {
  return (
    row.getBoundingClientRect().right -
    Number.parseFloat(getComputedStyle(row).paddingRight) -
    lastButtonOf(row).right
  );
}

function brokenWords(element: HTMLElement): string[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const broken: string[] = [];
  while (walker.nextNode() !== null) {
    const text = walker.currentNode;
    for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const lines = new Set([...range.getClientRects()].map(({ top }) => top));
      if (lines.size > 1) {
        broken.push(word[0]);
      }
    }
  }
  return broken;
}

function overlaps(row: HTMLElement): string[] {
  const title = titleOf(row).getBoundingClientRect();
  return [...row.querySelectorAll("button:not([inert])")]
    .filter((button) => {
      const { left, right, bottom } = button.getBoundingClientRect();
      return left < title.right && right > title.left && bottom > title.top;
    })
    .map((button) => button.textContent.trim());
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.removeAttribute("style");
  document.body.replaceChildren();
});

for (const platform of ["ios", "android"] as const) {
  test.each(platform === "ios" ? [...HEADERS, ...BARS] : HEADERS)(
    `keeps the words of %s whole beside its button on a narrow ${platform} phone at the largest text`,
    async (_, head) => {
      document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);

      const row = await headOn(platform, NARROW, head);

      expect(brokenWords(row)).toEqual([]);
      expect(overlaps(row)).toEqual([]);
      expect(roomAfterButton(row)).toBeGreaterThanOrEqual(-HALF_PIXEL);
    },
  );
}

test("keeps the light's button on its sheet at every narrow width", async () => {
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  const [, light] = HEADERS[0] ?? [];
  if (light === undefined) {
    throw new Error("there is no light header");
  }
  const row = await headOn("ios", NARROW, light);

  for (let width = 230; width <= 390; width += 8) {
    await page.viewport(width, NARROW.height);

    await expect
      .poll(() => roomAfterButton(row), { message: `at ${String(width)}px` })
      .toBeGreaterThanOrEqual(-ROUNDING_PX);
    await expect.poll(() => brokenWords(row)).toEqual([]);
  }
});

test("puts a title back between its buttons once it has the room", async () => {
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  const head = bar(m.library_categories(), m.library_categories_edit_short());
  const row = await headOn("ios", NARROW, head);
  const button = lastButtonOf(row);
  expect(titleOf(row).getBoundingClientRect().top).toBeGreaterThanOrEqual(
    button.bottom,
  );

  document.documentElement.style.removeProperty("--text-scale");

  await expect
    .poll(() => titleOf(row).getBoundingClientRect().top)
    .toBeLessThan(button.bottom);
});

test.each([
  ...HEADERS.map(([name, head]) => [name, head, PHONE] as const),
  ...BARS.map(([name, head]) => [name, head, PHONE] as const),
  ...HEADERS.map(([name, head]) => [`${name} (iPad)`, head, TABLET] as const),
])("centres the title of %s where it fits", async (_, head, viewport) => {
  const drawn = await headOn("ios", viewport, head);
  const row = drawn.getBoundingClientRect();
  const title = titleOf(drawn).getBoundingClientRect();

  expect(
    Math.abs(title.left + title.width / 2 - (row.left + row.width / 2)),
  ).toBeLessThanOrEqual(HALF_PIXEL);
});

test("shows an iPhone's whole line under a sheet's title with text at 1.3 times its size", async () => {
  document.documentElement.style.setProperty("--text-scale", "1.3");
  const row = await headOn("ios", PHONE, {
    header: {
      title: m.reader_jump_to_book(),
      subtitle: "Harbour Lights of the North · 14 books",
      doneLabel: m.reader_settings_done(),
      onDone: () => undefined,
    },
  });
  const line = row.querySelector("p");

  expect(line?.scrollWidth).toBeLessThanOrEqual(line?.clientWidth ?? 0);
  expect(line?.scrollHeight).toBeLessThanOrEqual(line?.clientHeight ?? 0);
});
