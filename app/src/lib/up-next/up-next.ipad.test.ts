import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import UpNextHarness from "./UpNextHarness.svelte";

const PHONE = { width: 390, height: 844 };
const HELD = [
  ["upright", { width: 834, height: 1194 }],
  ["on its side", { width: 1180, height: 820 }],
] as const;
const COLUMN = 480;
const MIN_TARGET = 44;
const NEVER_ANSWERS = new Promise<never>(() => undefined);

beforeEach(() => {
  Reflect.set(window, "__TAURI_INTERNALS__", { invoke: () => NEVER_ANSWERS });
  followCorePlatform("ios");
});

afterEach(() => {
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

async function openEnd(
  size: { width: number; height: number },
  props: { isSeriesEnd?: boolean } = {},
) {
  document.body.replaceChildren();
  await page.viewport(size.width, size.height);
  return render(UpNextHarness, props);
}

function boxOf(element: Element | null | undefined): DOMRect {
  if (element === null || element === undefined) {
    throw new Error("the element is not on screen");
  }
  return element.getBoundingClientRect();
}

function lookOf(element: Element): string[] {
  const { fontSize, fontWeight, borderRadius, backgroundColor, color } =
    getComputedStyle(element);
  return [fontSize, fontWeight, borderRadius, backgroundColor, color];
}

for (const [held, size] of HELD) {
  test(`draws the end of a book as on an iPhone, in a column in the middle, ${held}`, async () => {
    const parts = async (at: typeof PHONE) => {
      const screen = await openEnd(at);
      return [
        screen.getByRole("heading", { name: "Volume 3 finished" }),
        screen.getByRole("link", { name: "Read Volume 4" }),
        screen.getByRole("link", { name: "Back to the series" }),
        screen.getByRole("link", { name: "Back to Sample Series 04" }),
        screen.getByRole("heading", { name: "Up next" }),
      ].map((part) => lookOf(part.element()));
    };
    const onIphone = await parts(PHONE);

    const onIpad = await parts(size);

    expect(onIpad).toEqual(onIphone);
    const section = boxOf(document.querySelector("section"));
    expect(section.width).toBe(COLUMN);
    expect(section.x + section.width / 2).toBe(size.width / 2);
  });

  test(`centres the tick over the title, ${held}`, async () => {
    const screen = await openEnd(size);

    const title = boxOf(
      screen.getByRole("heading", { name: "Volume 3 finished" }).element(),
    );
    const tick = boxOf(document.querySelector("section [data-icon]"));

    expect(tick.x + tick.width / 2).toBeCloseTo(size.width / 2, 0);
    expect(title.x + title.width / 2).toBeCloseTo(size.width / 2, 0);
    expect(tick.bottom).toBeLessThanOrEqual(title.top);
  });

  test(`names the series once, under the title, ${held}`, async () => {
    const screen = await openEnd(size);

    await expect
      .element(screen.getByText("Sample Series 04 · marked as read"))
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("link", { name: "Sample Series 04", exact: true }),
      )
      .not.toBeInTheDocument();
  });

  test(`sets both buttons across the plate, ${held}`, async () => {
    const screen = await openEnd(size);

    const read = boxOf(
      screen.getByRole("link", { name: "Read Volume 4" }).element(),
    );
    const back = boxOf(
      screen.getByRole("link", { name: "Back to the series" }).element(),
    );

    expect(back.width).toBe(read.width);
    expect(back.x).toBe(read.x);
    expect(back.top).toBeGreaterThan(read.bottom);
    expect(back.height).toBeGreaterThanOrEqual(MIN_TARGET);
  });

  test(`ends a series as on an iPhone, ${held}`, async () => {
    const title = "You’ve read every book in this series";
    const onIphone = lookOf(
      (await openEnd(PHONE, { isSeriesEnd: true }))
        .getByRole("heading", { name: title })
        .element(),
    );

    const screen = await openEnd(size, { isSeriesEnd: true });

    expect(
      lookOf(screen.getByRole("heading", { name: title }).element()),
    ).toEqual(onIphone);
    expect(
      boxOf(screen.getByRole("link", { name: "Back to the library" }).element())
        .height,
    ).toBeGreaterThanOrEqual(MIN_TARGET);
  });
}
