import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { AutoScrollSpeed } from "./auto-scroll.ts";
import AutoScrollBarHarness from "./AutoScrollBarHarness.svelte";

const SMALLEST_PHONE = { width: 320, height: 568 };
const PHONE = { width: 390, height: 844 };
const THREE_SCREENS: AutoScrollSpeed = { kind: "set", screensPerMinute: 3 };
const MY_PACE: AutoScrollSpeed = { kind: "myPace", pagesPerMinute: 6.5 };
const PLAY_BUTTON_PX = 48;
const TARGET_PX = 44;

async function openBar(
  speed: AutoScrollSpeed,
  viewport = PHONE,
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("ios");
  document.documentElement.dataset.theme = "dark";
  await page.viewport(viewport.width, viewport.height);
  await render(AutoScrollBarHarness, {
    platform: "ios",
    speed,
    onSpeed: () => undefined,
  });
}

function barOf(): HTMLElement {
  return page
    .getByRole("region", { name: "Auto scroll" })
    .element() as HTMLElement;
}

function buttons(): readonly HTMLElement[] {
  return page
    .getByRole("button")
    .elements()
    .filter((button) => button instanceof HTMLElement);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

test("draws the bar as a glass capsule", async () => {
  await openBar(MY_PACE);
  const style = getComputedStyle(barOf());

  expect(style.backgroundColor).toBe(
    resolvedColour("--native-color-reader-bar-fill", "backgroundColor"),
  );
  expect(Number.parseFloat(style.borderRadius)).toBeGreaterThanOrEqual(
    barOf().getBoundingClientRect().height / 2,
  );
});

test("keeps the small lines in the bar's own ink, since the glass can lie over a white page", async () => {
  await openBar(MY_PACE);
  const { color } = getComputedStyle(barOf());

  for (const line of barOf().querySelectorAll("h2, p")) {
    expect(getComputedStyle(line).color).toBe(color);
  }
});

test("ends the bar with a round green Pause button", async () => {
  await openBar(THREE_SCREENS);
  const last = buttons().at(-1);
  const box = last?.getBoundingClientRect();

  expect(buttons().map((button) => button.getAttribute("aria-label"))).toEqual([
    "Slower",
    "Faster",
    "Stop auto scroll",
    "Pause",
  ]);
  expect([box?.width, box?.height]).toEqual([PLAY_BUTTON_PX, PLAY_BUTTON_PX]);
  expect(getComputedStyle(last as HTMLElement).backgroundColor).toBe(
    resolvedColour("--native-color-button-primary", "backgroundColor"),
  );
});

test("gives Slower, Faster and Stop a full target", async () => {
  await openBar(THREE_SCREENS);

  for (const button of buttons().slice(0, -1)) {
    const { width, height } = button.getBoundingClientRect();
    expect([width, height]).toEqual([TARGET_PX, TARGET_PX]);
  }
});

test.each([
  ["my pace", MY_PACE],
  ["a set speed", THREE_SCREENS],
])(
  "keeps everything inside the bar at %s on the smallest iPhone",
  async (_speed, speed) => {
    await openBar(speed, SMALLEST_PHONE);
    const bar = barOf().getBoundingClientRect();

    expect(bar.right).toBeLessThanOrEqual(SMALLEST_PHONE.width);
    for (const part of barOf().querySelectorAll("button, h2, p")) {
      const box = part.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(bar.right);
      expect(box.left).toBeGreaterThanOrEqual(bar.left);
      expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth + 1);
    }
  },
);

function brokenWords(line: Element): readonly string[] {
  const text = line.firstChild;
  if (!(text instanceof Text)) {
    return [];
  }
  return [...text.data.matchAll(/\S+/gu)]
    .filter(({ 0: word, index }) => {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const tops = [...range.getClientRects()].map(({ top }) => top);
      return new Set(tops).size > 1;
    })
    .map(([word]) => word);
}

test.each([
  ["the smallest iPhone", SMALLEST_PHONE, 1],
  ["the smallest iPhone at 200% text", SMALLEST_PHONE, 2],
  ["an iPhone at 200% text", PHONE, 2],
])("breaks no word of a set speed on %s", async (_place, viewport, scale) => {
  document.documentElement.style.setProperty("--text-scale", String(scale));
  await openBar(THREE_SCREENS, viewport);

  const lines = [...barOf().querySelectorAll("h2, p")];
  expect(lines).toHaveLength(2);
  expect(lines.flatMap(brokenWords)).toEqual([]);
});

test("keeps every button on one row on the smallest iPhone", async () => {
  await openBar(THREE_SCREENS, SMALLEST_PHONE);
  const middles = buttons().map((button) => {
    const { top, height } = button.getBoundingClientRect();
    return Math.round(top + height / 2);
  });

  expect(new Set(middles).size).toBe(1);
});

test("keeps Pause beside a set speed where the words have room", async () => {
  await openBar(THREE_SCREENS);
  const words = barOf().querySelector("h2")?.getBoundingClientRect();
  const pause = buttons().at(-1)?.getBoundingClientRect();

  expect(pause?.left).toBeGreaterThan(words?.right ?? Number.POSITIVE_INFINITY);
  expect(pause?.top).toBeLessThan(words?.bottom ?? 0);
});
