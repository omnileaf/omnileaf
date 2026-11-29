import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";

const SheetWithAppContext = WithAppContext<{ platform: Platform }>;

const PHONE = { width: 400, height: 800 };
const ROW_START = 16;
const SWITCH_END = 24;
const ONE_LINE_ROW = 56;
const TWO_LINE_ROW = 72;
const THREE_LINE_PADDING = 12;
const DISABLED_OPACITY = "0.38";

async function openSheet(platform: Platform = "android"): Promise<void> {
  document.body.replaceChildren();
  localStorage.clear();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(PHONE.width, PHONE.height);
  await render(SheetWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { platform },
  });
}

function asElement(element: Element | null | undefined): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no element");
  }
  return element;
}

function sheet(): DOMRect {
  return asElement(
    page.getByRole("dialog", { name: "Reading settings" }).element(),
  ).getBoundingClientRect();
}

function row(name: string): HTMLElement {
  return asElement(page.getByRole("switch", { name }).element());
}

function trackOf(found: HTMLElement): DOMRect {
  return asElement(found.lastElementChild).getBoundingClientRect();
}

function words(found: HTMLElement, text: string): HTMLElement {
  return asElement(
    Array.from(found.querySelectorAll("span")).findLast(
      (span) => span.textContent.trim() === text,
    ),
  );
}

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
  localStorage.clear();
});

test("sets a switch row 56px tall across the sheet, its title in the row's own type and its switch 24px from the edge", async () => {
  await openSheet();

  const crop = row("Crop white borders");
  const box = crop.getBoundingClientRect();
  const title = words(crop, "Crop white borders");
  const style = getComputedStyle(title);

  expect(box.height).toBeCloseTo(ONE_LINE_ROW, 0);
  expect(box.left).toBeCloseTo(sheet().left, 0);
  expect(box.width).toBeCloseTo(sheet().width, 0);
  expect(title.getBoundingClientRect().left - box.left).toBeCloseTo(
    ROW_START,
    0,
  );
  expect(sheet().right - trackOf(crop).right).toBeCloseTo(SWITCH_END, 0);
  expect(style.fontSize).toBe("16px");
  expect(style.fontWeight).toBe("400");
  expect(style.lineHeight).toBe("24px");
  expect(style.letterSpacing).toBe("0.5px");
});

test("sets a switch row with one line under its title 72px tall, the switch centred", async () => {
  await openSheet();

  const skip = row("Skip Up next");
  const box = skip.getBoundingClientRect();
  const line = getComputedStyle(words(skip, "Go straight to the next book."));
  const track = trackOf(skip);

  expect(box.height).toBeCloseTo(TWO_LINE_ROW, 0);
  expect(line.fontSize).toBe("14px");
  expect(line.lineHeight).toBe("20px");
  expect(track.top + track.height / 2).toBeCloseTo(box.top + box.height / 2, 0);
});

test("pads a switch row of three lines 12px and lines its switch up with the title", async () => {
  await openSheet();

  const learn = row("Learn my reading speed");
  const offsetOf = (rect: DOMRect): number =>
    rect.top - learn.getBoundingClientRect().top;

  expect(learn.getBoundingClientRect().height).toBeGreaterThan(TWO_LINE_ROW);
  expect(
    offsetOf(words(learn, "Learn my reading speed").getBoundingClientRect()),
  ).toBeCloseTo(THREE_LINE_PADDING, 0);
  await expect
    .poll(() => offsetOf(trackOf(learn)))
    .toBeCloseTo(THREE_LINE_PADDING, 0);
});

test("dims every word of a row that needs Learn my reading speed", async () => {
  await openSheet();

  await page.getByRole("switch", { name: "Learn my reading speed" }).click();

  const timeLeft = row("Show time left");
  await expect
    .element(page.getByRole("switch", { name: "Show time left" }))
    .toBeDisabled();
  expect(
    getComputedStyle(asElement(words(timeLeft, "Show time left").parentElement))
      .opacity,
  ).toBe(DISABLED_OPACITY);
});

test("ends Smart features with Turn all off as a 56px row across the sheet in the row's own type", async () => {
  await openSheet();

  const turnAllOff = asElement(
    page.getByRole("button", { name: "Turn all off" }).element(),
  );
  const box = turnAllOff.getBoundingClientRect();
  const label = getComputedStyle(words(turnAllOff, "Turn all off"));

  expect(box.height).toBeCloseTo(ONE_LINE_ROW, 0);
  expect(box.width).toBeCloseTo(sheet().width, 0);
  expect(label.fontSize).toBe("16px");
  expect(label.fontWeight).toBe("400");
});

test("keeps the other platforms' switch rows in the small type", async () => {
  await openSheet("ios");

  const crop = row("Crop white borders");

  expect(getComputedStyle(words(crop, "Crop white borders")).fontSize).toBe(
    "14px",
  );
  expect(crop.getBoundingClientRect().width).toBeLessThan(sheet().width);
});

const SLIDER_INSET = 16;

function sliderRoot(name: string | RegExp): HTMLElement {
  return asElement(
    page.getByRole("slider", { name }).element().closest("[data-slider-root]"),
  );
}

function expectAboveAcrossTheSheet(label: string, name: string | RegExp): void {
  const slider = sliderRoot(name).getBoundingClientRect();
  const title = asElement(
    page.getByText(label, { exact: true }).element(),
  ).getBoundingClientRect();

  expect(title.bottom).toBeLessThanOrEqual(slider.top);
  expect(title.left - sheet().left).toBeCloseTo(SLIDER_INSET, 0);
  expect(slider.left - sheet().left).toBeCloseTo(SLIDER_INSET, 0);
  expect(sheet().right - slider.right).toBeCloseTo(SLIDER_INSET, 0);
}

test("puts Brightness and Warmth above sliders as wide as the sheet's rows", async () => {
  await openSheet();

  expectAboveAcrossTheSheet("Brightness", "Brightness");
  expectAboveAcrossTheSheet("Warmth", "Warmth");
});

test("puts Screens a minute above a Material slider as wide as the sheet's rows", async () => {
  await openSheet();
  await page.getByRole("combobox", { name: "Reading mode" }).click();
  await page.getByRole("option", { name: "Long strip", exact: true }).click();
  await page.getByRole("radio", { name: /^Set speed/ }).click();

  expectAboveAcrossTheSheet("Screens a minute: 3", /^Screens a minute/);
});

const TEXT_SCALES = [1, 1.3, 2] as const;

function linesIn(found: HTMLElement): number {
  const words = asElement(found.firstElementChild);
  return Array.from(words.children).reduce((sum, child) => {
    const lineHeight = Number.parseFloat(getComputedStyle(child).lineHeight);
    return sum + Math.round(child.getBoundingClientRect().height / lineHeight);
  }, 0);
}

function switchOffset(found: HTMLElement): { top: number; centre: number } {
  const box = found.getBoundingClientRect();
  const track = trackOf(found);
  return {
    top: track.top - box.top,
    centre: track.top + track.height / 2 - (box.top + box.height / 2),
  };
}

function framesPassed(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
  });
}

test.each(TEXT_SCALES)(
  "centres a two-line row's switch and lines a longer row's up with its title at %sx text",
  async (scale) => {
    await openSheet();
    document.documentElement.style.setProperty("--text-scale", String(scale));
    await framesPassed();

    const offsets = ["Skip Up next", "Learn my reading speed"].map((name) => {
      const found = row(name);
      const offset = switchOffset(found);
      return linesIn(found) <= 2
        ? Math.round(offset.centre)
        : Math.round(offset.top) - THREE_LINE_PADDING;
    });

    expect(offsets).toEqual([0, 0]);
  },
);
