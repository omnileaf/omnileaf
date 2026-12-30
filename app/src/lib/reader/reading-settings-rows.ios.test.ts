import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import { showReadingSettingsTab } from "../../../tests/components/reading-settings-tab";
import { resolvedColour } from "../../../tests/components/resolved-colour";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";

const SheetWithAppContext = WithAppContext<{ platform: "ios" }>;

const PHONE = { width: 390, height: 844 };
const SMALL_PHONE = { width: 320, height: 568 };
const MARGIN = 16;
const ROW_PADDING = 14;
const ROW = 54;
const HEADER = 60;
const TARGET = 44;
const PAPER = "rgb(255, 255, 255)";

async function openSheet({
  size = PHONE,
  textScale = 1,
}: { size?: typeof PHONE; textScale?: number } = {}): Promise<void> {
  document.body.replaceChildren();
  localStorage.clear();
  followCorePlatform("ios");
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.setProperty("--text-scale", String(textScale));
  await page.viewport(size.width, size.height);
  await render(SheetWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { platform: "ios" },
  });
}

function asElement(element: Element | null | undefined): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no element");
  }
  return element;
}

function sheet(): HTMLElement {
  return asElement(
    page.getByRole("dialog", { name: "Reading settings" }).element(),
  );
}

/** Waits for the sheet to reach its stop, since a row still sits higher up while the sheet comes down. */
async function sheetAtRest(): Promise<void> {
  await Promise.all(
    sheet()
      .getAnimations()
      .map((each) => each.finished),
  );
}

function rowOf(field: string): HTMLElement {
  return asElement(
    page
      .getByRole("combobox", { name: field, exact: true })
      .element()
      .closest('[data-slot="setting-row"]'),
  );
}

function cardOf(row: Element): HTMLElement {
  let at = row.parentElement;
  while (at !== null && getComputedStyle(at).backgroundColor !== PAPER) {
    at = at.parentElement;
  }
  return asElement(at);
}

async function choose(name: string, option: string): Promise<void> {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
  localStorage.clear();
});

test("starts the iPhone's tabs 60px down the sheet, each 44px tall on the grouped grey", async () => {
  await openSheet();
  const list = page.getByRole("tablist").element().getBoundingClientRect();
  const tab = page.getByRole("tab", { name: "Page" }).element();

  expect(list.top - sheet().getBoundingClientRect().top).toBeCloseTo(HEADER, 0);
  expect(tab.getBoundingClientRect().height).toBeCloseTo(TARGET, 0);
  expect(getComputedStyle(tab).fontSize).toBe("14px");
  expect(getComputedStyle(sheet()).backgroundColor).toBe(
    resolvedColour("--native-color-grouped-sheet", "backgroundColor"),
  );
});

test("stands the iPhone's rows in one raised card 16px in from the sheet", async () => {
  await openSheet();
  const card = cardOf(rowOf("Preset"));
  const box = card.getBoundingClientRect();

  expect([box.left, PHONE.width - box.right]).toEqual([MARGIN, MARGIN]);
  expect(Number.parseFloat(getComputedStyle(card).borderRadius)).toBe(26);
  expect(cardOf(rowOf("Reading mode"))).toBe(card);
  expect(
    cardOf(page.getByRole("switch", { name: "Crop white borders" }).element()),
  ).toBe(card);
});

test("draws a choice as a 54px row: its label, its value in grey and a chevron", async () => {
  await openSheet();
  const row = rowOf("Page layout");
  const label = asElement(row.querySelector("label"));
  const value = page.getByRole("combobox", { name: "Page layout" }).element();
  const chevron = asElement(row.querySelector('[data-icon="chevron-right"]'));

  expect(row.getBoundingClientRect().height).toBeCloseTo(ROW, 0);
  expect(label.getBoundingClientRect().left).toBeCloseTo(
    MARGIN + ROW_PADDING,
    0,
  );
  expect(PHONE.width - chevron.getBoundingClientRect().right).toBeCloseTo(
    MARGIN + ROW_PADDING,
    0,
  );
  expect(getComputedStyle(label).fontSize).toBe("17px");
  expect(getComputedStyle(value).fontSize).toBe("15px");
  expect(getComputedStyle(value).color).toBe(
    resolvedColour("--color-muted", "color"),
  );
  expect(value.getBoundingClientRect().height).toBeGreaterThanOrEqual(TARGET);
});

test("ends every row of the iPhone's first card at the card's edge", async () => {
  await openSheet();
  const rotate = page
    .getByRole("button", { name: "Rotate", exact: true })
    .element();
  const count = page.getByRole("switch", { name: "Show page count" }).element();
  const width = cardOf(rotate).getBoundingClientRect().width;

  for (const row of [rotate, count, rowOf("Page filter")]) {
    expect(row.getBoundingClientRect().width).toBeCloseTo(width, 0);
    expect(getComputedStyle(row).borderTopWidth).toBe("1px");
  }
});

test("names a card of the iPhone's sheet in muted type above it", async () => {
  await openSheet();
  await showReadingSettingsTab("Controls");
  const heading = page.getByRole("heading", { name: "Pages", level: 3 });
  const style = getComputedStyle(heading.element());

  expect(style.fontSize).toBe("15px");
  expect(style.fontWeight).toBe("590");
  expect(style.color).toBe(resolvedColour("--color-muted", "color"));
  expect(heading.element().getBoundingClientRect().bottom).toBeCloseTo(
    cardOf(rowOf("Tap zones")).getBoundingClientRect().top,
    0,
  );
});

test("keeps the iPhone's own words in its rows", async () => {
  await openSheet();
  await showReadingSettingsTab("Controls");

  await expect
    .element(
      page.getByText(
        "Animated turns follow your finger. With reduced motion a drag still follows it, then settles at once.",
      ),
    )
    .toBeInTheDocument();
  await showReadingSettingsTab("Session");
  expect(
    page.getByText("When time is up, your book stays open.").elements(),
  ).toHaveLength(0);
});

test("draws no line along the top edge of a card on the iPhone", async () => {
  await openSheet();
  const slider = page.getByRole("slider", { name: "Brightness" }).element();
  const first = asElement(slider.closest("[class*='sheet-row']"));

  expect(getComputedStyle(first).borderTopWidth).toBe("0px");
  expect(getComputedStyle(rowOf("Preset")).borderTopWidth).toBe("0px");
});

test("keeps the iPhone's filter buttons inside their card", async () => {
  await openSheet();
  await choose("Page filter", "Sepia");
  const apply = page.getByRole("button", { name: "Apply filter" }).element();

  expect(
    cardOf(apply).getBoundingClientRect().right -
      apply.getBoundingClientRect().right,
  ).toBeCloseTo(ROW_PADDING, 0);
});

test("offers the iPhone's choices in rows a finger can hit", async () => {
  await openSheet();
  await page.getByRole("combobox", { name: "Page layout" }).click();

  for (const option of page.getByRole("option").elements()) {
    expect(option.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      TARGET,
    );
  }
});

test("draws the iPhone's light sliders with a white pill as large as a switch's knob", async () => {
  await openSheet();
  const slider = page.getByRole("slider", { name: "Brightness" }).element();
  const thumb = asElement(
    slider.parentElement?.querySelector("[data-progress-thumb]"),
  );
  const box = thumb.getBoundingClientRect();

  expect([box.width, box.height]).toEqual([37, 24]);
  expect(getComputedStyle(thumb).backgroundColor).toBe(
    resolvedColour("--native-color-switch-thumb", "backgroundColor"),
  );
  expect(slider.getBoundingClientRect().height).toBeGreaterThanOrEqual(TARGET);
});

test("puts the iPhone's Auto scroll choices in segments under their labels", async () => {
  await openSheet();
  await choose("Reading mode", "Long strip");
  await showReadingSettingsTab("Controls");
  const label = page.getByText("Speed", { exact: true }).element();
  const speed = page.getByRole("radiogroup", { name: "Speed", exact: true });

  expect(speed.element().getBoundingClientRect().top).toBeGreaterThan(
    label.getBoundingClientRect().bottom,
  );
  await speed.getByRole("radio", { name: "Set speed" }).click();
  await expect
    .element(page.getByRole("radiogroup", { name: "Save the speed for" }))
    .toBeInTheDocument();
});

test("keeps the iPhone's timer, duration and Start in one card", async () => {
  await openSheet();
  await showReadingSettingsTab("Session");
  const card = cardOf(rowOf("Duration"));
  const start = page.getByRole("button", { name: "Start", exact: true });

  expect(card.contains(page.getByRole("progressbar").element())).toBe(true);
  expect(card.contains(start.element())).toBe(true);
  expect(start.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(
    TARGET,
  );
});

test("gives the iPhone's smart features a card of their own", async () => {
  await openSheet();
  const learn = page.getByRole("switch", { name: "Learn my reading speed" });
  const card = cardOf(learn.element());

  expect(card).not.toBe(cardOf(rowOf("Preset")));
  expect(card.getBoundingClientRect().left).toBe(MARGIN);
});

test.each([
  ["a small iPhone", SMALL_PHONE, 1, ["Expand", "Collapse"]],
  [
    "a small iPhone at the largest text",
    SMALL_PHONE,
    2,
    ["Expand", "Collapse"],
  ],
  ["a small iPhone on its side", { width: 568, height: 320 }, 1, ["Collapse"]],
  [
    "a small iPhone on its side at the largest text",
    { width: 568, height: 320 },
    2,
    ["Collapse"],
  ],
])(
  "shows the whole first control at the low stop on %s, with the page above",
  async (_name, size, textScale, presses) => {
    await openSheet({ size, textScale });
    for (const name of presses) {
      await page.getByRole("button", { name, exact: true }).click();
    }
    await sheetAtRest();
    const preset = page.getByRole("combobox", { name: "Preset" });

    expect(preset.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      size.height,
    );
    expect(rowOf("Preset").getBoundingClientRect().bottom).toBeLessThanOrEqual(
      size.height,
    );
    expect(
      preset.element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(TARGET);
    expect(sheet().getBoundingClientRect().top).toBeGreaterThan(
      size.height / 4,
    );
  },
);
