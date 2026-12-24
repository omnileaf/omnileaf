import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { showReadingSettingsTab } from "../../../tests/components/reading-settings-tab";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";
import SheetSwitchRowHarness from "./SheetSwitchRowHarness.svelte";

const SheetWithAppContext = WithAppContext<{ platform: Platform }>;

const PHONE = { width: 400, height: 800 };
const ROW_START = 16;
const LIST_START = 16;
const SWITCH_END = 24;
const ONE_LINE_ROW = 56;
const TWO_LINE_ROW = 72;
const THREE_LINE_PADDING = 12;
const DISABLED_OPACITY = "0.3";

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
  await showReadingSettingsTab("Session");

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

  const summary = row("Book summary");
  const offsetOf = (rect: DOMRect): number =>
    rect.top - summary.getBoundingClientRect().top;

  expect(summary.getBoundingClientRect().height).toBeGreaterThan(TWO_LINE_ROW);
  expect(
    offsetOf(words(summary, "Book summary").getBoundingClientRect()),
  ).toBeCloseTo(THREE_LINE_PADDING, 0);
  await expect
    .poll(() => offsetOf(trackOf(summary)))
    .toBeCloseTo(THREE_LINE_PADDING, 0);
});

test("dims every word of a row that needs Learn my reading speed to 0.3, as the board", async () => {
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

const HELPER_TYPE = ["14px", "20px", "0.25px"];
const FOOTNOTE_TYPE = ["12px", "16px", "0.4px"];
const LABEL_TRACKING = "0.1px";
const PAGE_TURN_HELP =
  "Animated turns follow your finger. With reduced motion a drag still follows it, then settles at once.";

function helperType(text: string | RegExp): string[] {
  const style = getComputedStyle(
    asElement(page.getByText(text, { exact: true }).element()),
  );
  return [style.fontSize, style.lineHeight, style.letterSpacing];
}

test("sets a paged book's Apply to note and zoom hint at 12px on a 16px line, and Page turn's help as a row's supporting text", async () => {
  await openSheet();
  await page.getByRole("radio", { name: "This series" }).click();

  expect(helperType("For Sample Series only.")).toEqual(FOOTNOTE_TYPE);
  expect(helperType("Pinch or double-tap a page to zoom.")).toEqual(
    FOOTNOTE_TYPE,
  );
  await showReadingSettingsTab("Controls");
  expect(helperType(PAGE_TURN_HELP)).toEqual(HELPER_TYPE);
});

test.each([1, 2])(
  "starts Preset's label 16px below the sheet's draggable header at %sx text",
  async (scale) => {
    await openSheet();
    document.documentElement.style.setProperty("--text-scale", String(scale));
    await framesPassed();
    const title = asElement(
      page.getByRole("heading", { name: "Reading settings" }).element(),
    );
    const header = asElement(title.closest("[data-sheet-drag]"));
    const preset = asElement(
      page.getByText("Preset", { exact: true }).element(),
    ).getBoundingClientRect();

    expect(preset.top - header.getBoundingClientRect().bottom).toBeCloseTo(
      LIST_START,
      0,
    );
  },
);

test("tracks the sheet's setting labels 0.1px, as a headline", async () => {
  await openSheet();

  for (const label of ["Apply to", "Page layout", "Brightness", "Warmth"]) {
    expect(
      getComputedStyle(
        asElement(page.getByText(label, { exact: true }).element()),
      ).letterSpacing,
    ).toBe(LABEL_TRACKING);
  }
});

test("shows the speed and its help on Android and lets the keyboard choose Instant", async () => {
  await openSheet();
  await showReadingSettingsTab("Controls");
  const pageTurn = page.getByRole("combobox", { name: "Page turn" });

  await expect.element(pageTurn).toHaveTextContent("Normal · 350 ms");
  await expect.element(pageTurn).toHaveAccessibleDescription(PAGE_TURN_HELP);
  await pageTurn.click();
  await expect
    .element(
      page.getByRole("option", { name: "Normal · 350 ms", selected: true }),
    )
    .toBeVisible();
  await userEvent.keyboard("{Home}{Enter}");

  await expect.element(pageTurn).toHaveTextContent("Instant");
  await expect.element(pageTurn).toHaveAccessibleDescription(PAGE_TURN_HELP);
});

test("sets every helper line of a long strip's settings at 14px on a 20px line, as a row's supporting text", async () => {
  await openSheet();
  await page.getByRole("combobox", { name: "Reading mode" }).click();
  await page.getByRole("option", { name: "Long strip", exact: true }).click();
  await showReadingSettingsTab("Controls");
  await page.getByRole("radio", { name: /^Set speed/ }).click();

  expect(helperType("The middle always shows the controls.")).toEqual(
    HELPER_TYPE,
  );
  expect(helperType(/^Keeps scrolling with reduced motion/)).toEqual(
    HELPER_TYPE,
  );
  expect(helperType(/^Saved for /)).toEqual(HELPER_TYPE);
});

test("keeps the other platforms' helper lines in caption type", async () => {
  await openSheet("ios");

  expect(helperType("Pinch or double-tap a page to zoom.")[0]).toBe("12px");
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
  await showReadingSettingsTab("Controls");
  await page.getByRole("radio", { name: /^Set speed/ }).click();

  expectAboveAcrossTheSheet("Screens a minute: 3", /^Screens a minute/);
});

const TEXT_SCALES = [1, 1.3, 2] as const;
const CENTRED = "centred";
const AT_THE_TITLE = "at the title";
const ROWS_OF_KNOWN_LINES = [
  ["a title alone", CENTRED, undefined],
  ["a title over one line", CENTRED, "B"],
  ["a title over two lines", AT_THE_TITLE, "B\nB"],
  ["a title over three lines", AT_THE_TITLE, "B\nB\nB"],
] as const;

function framesPassed(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
  });
}

function switchPlace(found: HTMLElement): string {
  const box = found.getBoundingClientRect();
  const track = trackOf(found);
  const centreOffset =
    track.top + track.height / 2 - (box.top + box.height / 2);
  if (Math.round(centreOffset) === 0) {
    return CENTRED;
  }
  return Math.round(track.top - box.top) === THREE_LINE_PADDING
    ? AT_THE_TITLE
    : `${String(Math.round(track.top - box.top))}px down`;
}

describe.each(TEXT_SCALES)("at %sx text", (scale) => {
  test.each(ROWS_OF_KNOWN_LINES)(
    "places the switch of %s %s",
    async (_name, place, line) => {
      document.body.replaceChildren();
      followCorePlatform("android");
      document.documentElement.dataset.theme = "dark";
      document.documentElement.style.setProperty("--text-scale", String(scale));
      await page.viewport(PHONE.width, PHONE.height);
      await render(SheetSwitchRowHarness, { line });
      await framesPassed();

      expect(switchPlace(row("A"))).toBe(place);
    },
  );
});

test("says only that animated turns follow your finger on Linux, as its board does", async () => {
  await openSheet("linux");

  await expect
    .element(
      page.getByText("Animated turns follow your finger.", { exact: true }),
    )
    .toBeVisible();
  expect(page.getByText(PAGE_TURN_HELP, { exact: true }).elements()).toEqual(
    [],
  );
});
