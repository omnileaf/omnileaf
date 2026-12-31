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
const EDGE = 16;
/** Leaves no room beside a row's name in any font a machine may draw it in. */
const LARGEST_TEXT = 2;
const ROW = 60;
const ROW_ICON = 20;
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

async function choose(name: string, option: string): Promise<void> {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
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

test("sets a switch row 60px tall over a divider, its title at 16px and its switch at the row's end", async () => {
  await openSheet();

  const crop = row("Crop white borders");
  const box = crop.getBoundingClientRect();
  const title = words(crop, "Crop white borders");
  const style = getComputedStyle(title);

  expect(box.height).toBeCloseTo(ROW, 0);
  expect(getComputedStyle(crop).borderBottomWidth).toBe("1px");
  expect(title.getBoundingClientRect().left - sheet().left).toBeCloseTo(
    EDGE,
    0,
  );
  expect(sheet().right - trackOf(crop).right).toBeCloseTo(EDGE, 0);
  expect(style.fontSize).toBe("16px");
  expect(style.fontWeight).toBe("400");
  expect(style.lineHeight).toBe("24px");
});

test("sets the line under a switch's title at 13px on an 18px line", async () => {
  await openSheet();
  await showReadingSettingsTab("Session");

  const skip = row("Skip Up next");
  const line = getComputedStyle(words(skip, "Go straight to the next book."));

  expect(skip.getBoundingClientRect().height).toBeCloseTo(ROW, 0);
  expect(line.fontSize).toBe("13px");
  expect(line.lineHeight).toBe("18px");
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

test("ends Smart features with Turn all off as a 60px row with its icon at the end", async () => {
  await openSheet();

  const turnAllOff = asElement(
    page.getByRole("button", { name: "Turn all off" }).element(),
  );
  const box = turnAllOff.getBoundingClientRect();
  const label = getComputedStyle(words(turnAllOff, "Turn all off"));

  const icon = asElement(turnAllOff.querySelector("[data-icon=power]"));

  expect(box.height).toBeCloseTo(ROW, 0);
  expect(sheet().right - icon.getBoundingClientRect().right).toBeCloseTo(
    EDGE,
    0,
  );
  expect(icon.getBoundingClientRect().width).toBeCloseTo(ROW_ICON, 0);
  expect(getComputedStyle(icon).color).toBe(label.color);
  expect(getComputedStyle(turnAllOff).borderBottomWidth).toBe("1px");
  expect(label.fontSize).toBe("16px");
  expect(label.fontWeight).toBe("400");
});

test("turns the page from a 60px row with its icon at the end", async () => {
  await openSheet();

  const rotate = asElement(
    page.getByRole("button", { name: "Rotate" }).element(),
  );
  const icon = asElement(
    rotate.querySelector("[data-icon]"),
  ).getBoundingClientRect();

  expect(rotate.getBoundingClientRect().height).toBeCloseTo(ROW, 0);
  expect(icon.width).toBeCloseTo(ROW_ICON, 0);
  expect(sheet().right - icon.right).toBeCloseTo(EDGE, 0);
});

test("draws an iPhone's switch rows in its own row type", async () => {
  await openSheet("ios");

  const crop = row("Crop white borders");

  expect(getComputedStyle(words(crop, "Crop white borders")).fontSize).toBe(
    "17px",
  );
  expect(crop.getBoundingClientRect().width).toBeLessThan(sheet().width);
});

const HELPER_TYPE = ["13px", "18px"];
const PAGE_TURN_HELP = "Animated turns follow your finger.";

function helperType(text: string | RegExp): string[] {
  const style = getComputedStyle(
    asElement(page.getByText(text, { exact: true }).element()),
  );
  return [style.fontSize, style.lineHeight];
}

test("sets every line under a paged book's rows at 13px", async () => {
  await openSheet();
  await choose("Apply to", "This series");

  expect(helperType("For Sample Series only.")).toEqual(HELPER_TYPE);
  expect(helperType("Pinch or double-tap a page to zoom.")).toEqual(
    HELPER_TYPE,
  );
  await showReadingSettingsTab("Controls");
  expect(helperType(PAGE_TURN_HELP)).toEqual(HELPER_TYPE);
});

test.each([1, 2])(
  "starts Preset's row right below the sheet's draggable header at %sx text",
  async (scale) => {
    await openSheet();
    document.documentElement.style.setProperty("--text-scale", String(scale));
    await framesPassed();
    const title = asElement(
      page.getByRole("heading", { name: "Reading settings" }).element(),
    );
    const header = asElement(title.closest("[data-sheet-drag]"));
    const preset = asElement(
      page
        .getByRole("combobox", { name: "Preset" })
        .element()
        .closest('[data-slot="setting-row"]'),
    ).getBoundingClientRect();

    expect(preset.top).toBeCloseTo(header.getBoundingClientRect().bottom, 0);
  },
);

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

test("sets every line under a long strip's rows at 13px", async () => {
  await openSheet();
  await choose("Reading mode", "Long strip");
  await showReadingSettingsTab("Controls");
  await choose("Speed", "Set speed");

  expect(helperType("The middle always shows the controls.")).toEqual(
    HELPER_TYPE,
  );
  expect(helperType(/^Keeps scrolling with reduced motion/)).toEqual(
    HELPER_TYPE,
  );
  expect(helperType(/^Saved for /)).toEqual(HELPER_TYPE);
});

test("keeps the other platforms' helper lines in caption type", async () => {
  await openSheet("linux");

  expect(helperType("Pinch or double-tap a page to zoom.")[0]).toBe("12px");
});

async function speedRow(): Promise<{ label: DOMRect; slider: DOMRect }> {
  await openSheet();
  await choose("Reading mode", "Long strip");
  await showReadingSettingsTab("Controls");
  await choose("Speed", "Set speed");

  const slider = page
    .getByRole("slider", { name: /^Screens a minute/ })
    .element()
    .closest("[data-slider-root]");
  const label = page.getByText("Screens a minute: 3", { exact: true });
  return {
    label: asElement(label.element()).getBoundingClientRect(),
    slider: asElement(slider).getBoundingClientRect(),
  };
}

test("puts Screens a minute beside a Material slider that ends with the sheet's rows", async () => {
  const { label, slider } = await speedRow();

  expect(label.left - sheet().left).toBeCloseTo(EDGE, 0);
  expect(sheet().right - slider.right).toBeCloseTo(EDGE, 0);
  expect(label.right).toBeLessThan(slider.left);
});

test("keeps the slider at the end of the row once large text puts it on a line of its own", async () => {
  document.documentElement.style.setProperty(
    "--text-scale",
    String(LARGEST_TEXT),
  );
  const { label, slider } = await speedRow();

  expect(slider.top).toBeGreaterThanOrEqual(label.bottom);
  expect(sheet().right - slider.right).toBeCloseTo(EDGE, 0);
});

const TEXT_SCALES = [1, 1.3, LARGEST_TEXT] as const;
const ROWS_OF_KNOWN_LINES = [
  ["a title alone", undefined],
  ["a title over one line", "B"],
  ["a title over two lines", "B\nB"],
  ["a title over three lines", "B\nB\nB"],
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

function contentMiddle(found: HTMLElement): number {
  const { top } = found.getBoundingClientRect();
  return top + found.clientHeight / 2;
}

describe.each(TEXT_SCALES)("at %sx text", (scale) => {
  test.each(ROWS_OF_KNOWN_LINES)(
    "centres the switch of %s",
    async (_name, line) => {
      document.body.replaceChildren();
      followCorePlatform("android");
      document.documentElement.dataset.theme = "dark";
      document.documentElement.style.setProperty("--text-scale", String(scale));
      await page.viewport(PHONE.width, PHONE.height);
      await render(SheetSwitchRowHarness, { line });
      await framesPassed();

      const track = trackOf(row("A"));
      expect(track.top + track.height / 2).toBeCloseTo(
        contentMiddle(row("A")),
        0,
      );
    },
  );
});

test("says only that animated turns follow your finger on Linux, as its board does", async () => {
  await openSheet("linux");

  await expect
    .element(page.getByText(PAGE_TURN_HELP, { exact: true }))
    .toBeVisible();
  expect(page.getByText(/settles at once/u).elements()).toEqual([]);
});
