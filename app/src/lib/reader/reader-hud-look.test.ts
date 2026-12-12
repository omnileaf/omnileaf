import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import type { BookKindName } from "#lib/series-sections/book-number-words.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import ReaderHudHarness from "./ReaderHudHarness.svelte";

const PHONE = { width: 400, height: 800 };
const NARROW_PHONE_WIDTH = 360;
const LONGEST_TIME_LEFT = (12 * 60 + 59) * 60;
const PLATFORMS = ["android", "ios", "linux", "macos", "windows"] as const;
const STRIP_HEIGHT = 64;
const STRIP_COLUMNS = 3;
const PILL = { width: 56, height: 32 };
const PANEL_SIDE_PADDING = 16;
const STRIP_OVERHANG = 8;
const SLIDER_ROW = 44;
const ANDROID_ROW_GAP = 4;
const ANDROID_TIME_ICON = 16;
const PREVIEW_COUNT = 6;
const PREVIEW_TILE = { width: 52, height: 86 };
const PREVIEW_PAGE = { width: 40, height: 60 };
const PREVIEW_GAP = 6;

async function openHud(
  platform: Platform,
  options: {
    isTwoUp?: boolean;
    isLit?: boolean;
    canPlay?: boolean;
    hidesSlider?: boolean;
    showsPreviews?: boolean;
    secondsLeft?: number;
    timeLeftIn?: BookKindName;
    width?: number;
  } = {},
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(options.width ?? PHONE.width, PHONE.height);
  await render(ReaderHudHarness, { platform, ...options });
}

function strip(): HTMLElement {
  const element = page.getByRole("group", { name: "Quick settings" }).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the reader drew no quick settings");
  }
  return element;
}

function items(): HTMLElement[] {
  return [...strip().querySelectorAll("button")].filter(
    (item): item is HTMLButtonElement =>
      item instanceof HTMLButtonElement && item.offsetParent !== null,
  );
}

function pillOf(item: HTMLElement): HTMLElement {
  const icon = item.querySelector("[data-icon]");
  const pill = icon?.parentElement;
  if (!(pill instanceof HTMLElement) || pill === item) {
    throw new Error("the quick setting drew no icon pill");
  }
  return pill;
}

function timeLeft(kind: BookKindName = "chapter"): HTMLElement {
  const element = page.getByText(new RegExp(`left in this ${kind}$`)).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the reader drew no time left");
  }
  return element;
}

function linesOf(element: HTMLElement): number {
  const tops = [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .flatMap((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].map((rect) => Math.round(rect.top));
    });
  return new Set(tops).size;
}

afterEach(() => {
  solidReaderBars.choose(false);
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("lays Android's quick settings out as a 64 tall strip of three equal columns", async () => {
  await openHud("android");

  const box = strip().getBoundingClientRect();
  const columns = items().map((item) => item.getBoundingClientRect());

  expect(box.height).toBeCloseTo(STRIP_HEIGHT, 0);
  expect(box.width).toBeCloseTo(
    PHONE.width - 2 * PANEL_SIDE_PADDING + 2 * STRIP_OVERHANG,
    0,
  );
  expect(columns).toHaveLength(STRIP_COLUMNS);
  for (const column of columns) {
    expect(column.width).toBeCloseTo(box.width / STRIP_COLUMNS, 0);
  }
});

test("draws each Android quick setting as a 56 by 32 pill over a muted label with no border", async () => {
  await openHud("android");

  for (const item of items()) {
    const pill = pillOf(item).getBoundingClientRect();
    const style = getComputedStyle(item);

    expect([pill.width, pill.height]).toEqual([PILL.width, PILL.height]);
    expect(
      Number.parseFloat(getComputedStyle(pillOf(item)).borderTopLeftRadius),
    ).toBeGreaterThanOrEqual(PILL.height / 2);
    expect(style.borderTopWidth).toBe("0px");
    expect(style.flexDirection).toBe("column");
    expect(style.fontSize).toBe("12px");
    expect(style.letterSpacing).toBe("0.5px");
    expect(style.fontWeight).toBe("500");
  }
});

test("tints a pressed Android quick setting's pill and leaves the others clear", async () => {
  await openHud("android", { isTwoUp: true });

  const [, twoPages, light] = items();

  expect(
    getComputedStyle(pillOf(twoPages as HTMLElement)).backgroundColor,
  ).toBe(resolvedColour("--native-color-tab-pill", "backgroundColor"));
  expect(getComputedStyle(pillOf(light as HTMLElement)).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
});

test("darkens a pressed Android quick setting's label on solid bars", async () => {
  solidReaderBars.choose(true);
  await openHud("android", { isTwoUp: true });

  const [, twoPages, light] = items();

  expect(getComputedStyle(twoPages as HTMLElement).color).not.toBe(
    getComputedStyle(light as HTMLElement).color,
  );
});

test("groups the quick settings as a centred capsule on iOS phones", async () => {
  await openHud("ios");
  const style = getComputedStyle(strip());

  expect(style.flexWrap).toBe("wrap");
  expect(style.justifyContent).toBe("center");
  expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(0);
});

test("groups the quick settings as a raised wrapping row on the other desktops", async () => {
  await openHud("linux");
  const style = getComputedStyle(strip());

  expect(style.flexWrap).toBe("wrap");
  expect(style.alignItems).toBe("stretch");
  expect(style.boxShadow).not.toBe("none");
});

test("groups the quick settings as a centred row of command buttons on Windows", async () => {
  await openHud("windows");
  const style = getComputedStyle(strip());

  expect(style.flexWrap).toBe("wrap");
  expect(style.justifyContent).toBe("center");
  expect(style.alignItems).toBe("center");
  expect(style.columnGap).toBe("2px");
});

test("keeps the bordered segmented group on the other platforms", async () => {
  await openHud("linux");

  for (const item of items()) {
    expect(getComputedStyle(item).borderTopWidth).toBe("1px");
  }
});

test("keeps the page slider while the strip is not on screen even when auto-scroll is offered", async () => {
  await openHud("android", { canPlay: true, hidesSlider: false });

  await expect.element(page.getByRole("slider")).toBeInTheDocument();
});

test("leaves the page slider to the strip's own scrubber once the strip is on screen", async () => {
  await openHud("android", { canPlay: true, hidesSlider: true });

  expect(page.getByRole("slider").elements()).toHaveLength(0);
});

test("stacks Android's quick settings, the slider row and the time left 4 apart", async () => {
  await openHud("android");

  const quick = strip().getBoundingClientRect();
  const time = timeLeft().getBoundingClientRect();

  expect(time.top - quick.bottom).toBeCloseTo(
    SLIDER_ROW + 2 * ANDROID_ROW_GAP,
    0,
  );
});

test("sets Android's time left in the muted 12 medium label type with a 16 clock", async () => {
  await openHud("android");
  const style = getComputedStyle(timeLeft());
  const [, , light] = items();

  expect([style.fontSize, style.fontWeight, style.letterSpacing]).toEqual([
    "12px",
    "500",
    "0.5px",
  ]);
  expect(style.color).toBe(getComputedStyle(light as HTMLElement).color);
  expect(
    timeLeft().querySelector("svg, [data-icon]")?.getBoundingClientRect().width,
  ).toBe(ANDROID_TIME_ICON);
});

test("drops Android's time left while the page previews show", async () => {
  await openHud("android", { showsPreviews: true });

  page.getByRole("slider").element().focus();

  await expect
    .element(page.getByRole("list", { name: "Nearby pages" }))
    .toBeInTheDocument();
  expect(page.getByText(/left in this chapter/).elements()).toHaveLength(0);
});

test("keeps the time left under the page previews on the other platforms", async () => {
  await openHud("ios", { showsPreviews: true });

  page.getByRole("slider").element().focus();

  await expect
    .element(page.getByRole("list", { name: "Nearby pages" }))
    .toBeInTheDocument();
  expect(page.getByText(/left in this chapter/).elements()).toHaveLength(1);
});

for (const timeLeftIn of ["chapter", "volume", "book"] as const) {
  test(`names the open ${timeLeftIn} in the time left`, async () => {
    await openHud("android", { timeLeftIn });

    expect(timeLeft(timeLeftIn).textContent.trim()).toBe(
      `About 10 min left in this ${timeLeftIn}`,
    );
  });
}

for (const platform of PLATFORMS) {
  test(`keeps the longest time left on one line at 360 wide on ${platform}`, async () => {
    for (const timeLeftIn of ["chapter", "volume"] as const) {
      await openHud(platform, {
        secondsLeft: LONGEST_TIME_LEFT,
        timeLeftIn,
        width: NARROW_PHONE_WIDTH,
      });
      const line = timeLeft(timeLeftIn);

      expect(line.textContent.trim()).toBe(
        `About 12 h 59 min left in this ${timeLeftIn}`,
      );
      expect(linesOf(line)).toBe(1);
      expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
    }
  });
}

function previews(): HTMLElement[] {
  return [
    ...page
      .getByRole("list", { name: "Nearby pages" })
      .element()
      .querySelectorAll("button"),
  ].filter(
    (button): button is HTMLButtonElement =>
      button instanceof HTMLButtonElement && button.offsetParent !== null,
  );
}

test("draws Android's page previews as 52 by 86 tiles 6 apart, each a 40 by 60 page over a 12 medium number", async () => {
  await openHud("android", { showsPreviews: true });
  page.getByRole("slider").element().focus();
  await expect
    .element(page.getByRole("list", { name: "Nearby pages" }))
    .toBeInTheDocument();

  const tiles = previews();
  const boxes = tiles.map((tile) => tile.getBoundingClientRect());
  const [first, second] = boxes;
  const picture = tiles[0]?.firstElementChild?.getBoundingClientRect();
  const number = getComputedStyle(tiles[0]?.lastElementChild ?? document.body);

  expect(boxes).toHaveLength(PREVIEW_COUNT);
  expect([first?.width, first?.height]).toEqual([
    PREVIEW_TILE.width,
    PREVIEW_TILE.height,
  ]);
  expect((second?.left ?? 0) - (first?.right ?? 0)).toBeCloseTo(PREVIEW_GAP, 0);
  expect([picture?.width, picture?.height]).toEqual([
    PREVIEW_PAGE.width,
    PREVIEW_PAGE.height,
  ]);
  expect([number.fontSize, number.fontWeight, number.letterSpacing]).toEqual([
    "12px",
    "500",
    "0.5px",
  ]);
});

test("marks Android's shown page preview with an accent outline and its number in the main ink on see-through bars, leaving the others at full strength", async () => {
  await openHud("android", { showsPreviews: true });
  page.getByRole("slider").element().focus();
  await expect
    .element(page.getByRole("list", { name: "Nearby pages" }))
    .toBeInTheDocument();
  const shown = document.querySelector("[aria-current='page'] button");
  const other = document.querySelector("li:not([aria-current]) button");

  expect(shown && getComputedStyle(shown).color).toBe(
    resolvedColour("--foreground", "color"),
  );
  expect(
    shown?.firstElementChild &&
      getComputedStyle(shown.firstElementChild).outlineColor,
  ).toBe(resolvedColour("--native-color-button-primary", "outlineColor"));
  expect(
    other?.firstElementChild &&
      getComputedStyle(other.firstElementChild).opacity,
  ).toBe("1");
  const [, , light] = items();
  expect(other && getComputedStyle(other).color).toBe(
    getComputedStyle(light as HTMLElement).color,
  );
});
