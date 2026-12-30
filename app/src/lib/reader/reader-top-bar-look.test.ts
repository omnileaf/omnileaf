import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import ReaderTopBarHarness from "./ReaderTopBarHarness.svelte";

const PHONE = { width: 400, height: 800 };
const CHEVRON_PX = 16;
const SERIES = "Sample Series";
const BAR_EDGE = 4;
const BACK_FACE = 40;
const BACK_HIT_OUTSET = 4;
const ACTION_GAP = 8;
const READER_WHITE = "rgb(255, 255, 255)";

async function openBar(
  platform: Platform,
  shown: { isBookmarked?: boolean; isInLibrary?: boolean } = {},
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
  await render(ReaderTopBarHarness, { platform, ...shown });
}

function jumpTrigger(): HTMLElement {
  const element = page
    .getByRole("button", { name: /Jump to a book/ })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the top bar drew no jump trigger");
  }
  return element;
}

function textOf(text: string): HTMLElement {
  const element = [...jumpTrigger().querySelectorAll("span")].findLast(
    (span) => span.textContent.trim() === text,
  );
  if (!(element instanceof HTMLElement)) {
    throw new Error(`the jump trigger drew no ${text}`);
  }
  return element;
}

afterEach(() => {
  solidReaderBars.choose(false);
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.removeAttribute("style");
  document.body.replaceChildren();
});

for (const platform of ["ios", "android"] as const) {
  test(`draws a book from outside the library in the bar's own ink on ${platform}, not the reader's white`, async () => {
    document.body.style.color = READER_WHITE;
    await openBar(platform, { isInLibrary: false });
    const title = page.getByText("Volume 2", { exact: true }).first();
    const back = page.getByRole("link", { name: "Back to Sample Series" });

    const ink = getComputedStyle(title.element()).color;

    expect(ink).not.toBe(READER_WHITE);
    expect(ink).toBe(getComputedStyle(back.element()).color);
  });
}

test("sets Android's series title at 22 over 28 in a regular weight inside the jump trigger", async () => {
  await openBar("android");
  const style = getComputedStyle(textOf(SERIES));

  expect(style.fontSize).toBe("22px");
  expect(style.lineHeight).toBe("28px");
  expect(style.fontWeight).toBe("400");
});

test("sets Android's book line at 12 over 16 with a 16 chevron after the book name, in the strong ink on solid bars", async () => {
  solidReaderBars.choose(true);
  await openBar("android");
  const book = getComputedStyle(textOf("Volume 2"));
  const pageText = getComputedStyle(textOf("· Page 4 of 64"));
  const chevron = jumpTrigger().querySelector("[data-icon='chevron-down']");

  expect(book.fontSize).toBe("12px");
  expect(book.lineHeight).toBe("16px");
  expect(book.fontWeight).toBe("500");
  expect(book.letterSpacing).toBe("0.5px");
  expect(book.color).not.toBe(pageText.color);
  expect(chevron?.getBoundingClientRect().width).toBe(CHEVRON_PX);
  expect(chevron?.getBoundingClientRect().height).toBe(CHEVRON_PX);
});

test("makes the whole Android title block the jump button", async () => {
  await openBar("android");
  const trigger = jumpTrigger().getBoundingClientRect();

  expect(trigger.height).toBeGreaterThanOrEqual(
    textOf(SERIES).getBoundingClientRect().height +
      textOf("Volume 2").getBoundingClientRect().height,
  );
  expect(jumpTrigger().contains(textOf(SERIES))).toBe(true);
});

test("keeps the iPhone's 14 semibold series title", async () => {
  await openBar("ios");
  const style = getComputedStyle(textOf(SERIES));

  expect(style.fontSize).toBe("14px");
  expect(style.fontWeight).toBe("600");
});

function boxNamed(role: "link" | "button", name: string): DOMRect {
  const element = page.getByRole(role, { name, exact: true }).element();
  return element.getBoundingClientRect();
}

test("leads Android's top bar with a 40px back face inside a 48px target, followed by the title", async () => {
  await openBar("android");
  const back = boxNamed("link", "Back to Sample Series");
  const backLink = page
    .getByRole("link", { name: "Back to Sample Series" })
    .element();

  expect([back.left, back.width, back.height]).toEqual([
    BAR_EDGE + BACK_HIT_OUTSET,
    BACK_FACE,
    BACK_FACE,
  ]);
  const midY = back.top + back.height / 2;
  expect(backLink.contains(document.elementFromPoint(BAR_EDGE, midY))).toBe(
    true,
  );
  expect(backLink.contains(document.elementFromPoint(BAR_EDGE - 1, midY))).toBe(
    false,
  );
  expect(getComputedStyle(backLink).color).toBe(
    getComputedStyle(textOf(SERIES)).color,
  );
  expect(jumpTrigger().getBoundingClientRect().left).toBe(
    back.right + BACK_HIT_OUTSET,
  );
});

test("runs Android's title to 4 from the actions, which sit 8 apart and 4 from the end", async () => {
  await openBar("android");
  const bookmark = boxNamed("button", "Bookmark this page");
  const settings = boxNamed("button", "Reading settings");
  const more = boxNamed("button", "More for Volume 2");

  expect(bookmark.left - jumpTrigger().getBoundingClientRect().right).toBe(
    BAR_EDGE,
  );
  expect(settings.left - bookmark.right).toBe(ACTION_GAP);
  expect(more.left - settings.right).toBe(ACTION_GAP);
  expect(PHONE.width - more.right).toBe(BAR_EDGE);
});

test("draws Android's bookmarked page's icon in the accent", async () => {
  await openBar("android", { isBookmarked: true });
  const bookmark = page
    .getByRole("button", { name: "Bookmark this page" })
    .element();

  expect(getComputedStyle(bookmark).color).toBe(
    resolvedColour("--color-accent", "color"),
  );
});
