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

type HarnessProps = {
  platform: Platform;
  canUseMyPace?: boolean;
  isLocked?: boolean;
};

const SheetWithAppContext = WithAppContext<HarnessProps>;

const PHONE = { width: 390, height: 844 };
const NARROW = { width: 320, height: 640 };
const TABLET = { width: 900, height: 800 };
const EDGE = 16;
const ROW = 60;
const TARGET = 48;
const NARROWEST_CHOICE = 132;
const SLIDER = 212;
const SAVED_PAGE = 48;
const LONG_PRESET = "A rather long name for scans";

const PAGED_CHOICES = {
  Page: [
    "Preset",
    "Apply to",
    "Reading mode",
    "Page layout",
    "Fit page to",
    "Page filter",
  ],
  Controls: ["Apply to", "Controls", "Tap zones", "Page turn"],
  Session: ["Duration"],
} as const;

const STRIP_CHOICES = {
  Page: ["Preset", "Apply to", "Reading mode", "Page filter"],
  Controls: ["Apply to", "Tap to scroll", "Speed", "Save the speed for"],
  Session: ["Duration"],
} as const;

async function openSheet({
  size = PHONE,
  scale = 1,
  phoneScale = 1,
  savedPreset,
  ...pageProps
}: Partial<HarnessProps> & {
  size?: { width: number; height: number };
  scale?: number;
  phoneScale?: number;
  savedPreset?: string;
} = {}): Promise<void> {
  const platform = pageProps.platform ?? "android";
  document.body.replaceChildren();
  localStorage.clear();
  if (savedPreset !== undefined) {
    localStorage.setItem(
      "omnileaf.readingPresets",
      JSON.stringify([{ name: savedPreset, preset: { pageFilter: "sepia" } }]),
    );
  }
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  document.documentElement.style.setProperty("--text-scale", String(scale));
  document.documentElement.style.setProperty(
    "--system-font-scale",
    String(phoneScale),
  );
  await page.viewport(size.width, size.height);
  await render(SheetWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { ...pageProps, platform },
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

function sidePanel(): { left: number; right: number } {
  const panel = asElement(
    page.getByRole("complementary", { name: "Reading settings" }).element(),
  );
  const left = panel.getBoundingClientRect().left + panel.clientLeft;
  return { left, right: left + panel.clientWidth };
}

function choice(name: string): HTMLElement {
  return asElement(page.getByRole("combobox", { name, exact: true }).element());
}

function rowOf(element: HTMLElement): HTMLElement {
  return asElement(element.closest('[data-slot="setting-row"]'));
}

function labelOf(name: string): HTMLElement {
  return asElement(rowOf(choice(name)).querySelector("label"));
}

function middleOf({ top, height }: DOMRect): number {
  return top + height / 2;
}

async function choose(name: string, option: string): Promise<void> {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

function comesBefore(first: Element, second: Element): boolean {
  return (
    (first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

function inDocumentOrder(elements: readonly Element[]): boolean {
  return elements.every(
    (element, index) =>
      index === 0 || comesBefore(elements[index - 1] ?? element, element),
  );
}

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  document.documentElement.style.removeProperty("--system-font-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
  localStorage.clear();
});

async function expectChoicesDrawnAsRows(
  tab: keyof typeof PAGED_CHOICES,
  names: readonly string[],
): Promise<void> {
  await showReadingSettingsTab(tab);
  for (const name of names) {
    const button = choice(name).getBoundingClientRect();
    const label = labelOf(name).getBoundingClientRect();
    const row = rowOf(choice(name));
    const end = sheet().right - EDGE - (name === "Preset" ? 34 : 0);

    expect.soft(label.left - sheet().left, name).toBeCloseTo(EDGE, 0);
    expect.soft(end - button.right, name).toBeCloseTo(0, 0);
    expect.soft(middleOf(label), name).toBeCloseTo(middleOf(button), 0);
    expect.soft(button.height, name).toBeGreaterThanOrEqual(TARGET);
    expect.soft(button.width, name).toBeGreaterThanOrEqual(NARROWEST_CHOICE);
    expect.soft(row.getBoundingClientRect().height, name).toBeCloseTo(ROW, 0);
    expect.soft(getComputedStyle(row).borderBottomWidth, name).toBe("1px");
  }
  expect(page.getByRole("combobox").elements()).toHaveLength(names.length);
}

describe.each(["Page", "Controls", "Session"] as const)("the %s tab", (tab) => {
  test("puts each choice at the end of its row, over a divider", async () => {
    await openSheet();

    await expectChoicesDrawnAsRows(tab, PAGED_CHOICES[tab]);
  });

  test("draws the same rows in a tablet's side panel", async () => {
    await openSheet({ size: TABLET });
    await showReadingSettingsTab(tab);

    for (const name of PAGED_CHOICES[tab]) {
      const button = choice(name).getBoundingClientRect();
      const label = labelOf(name).getBoundingClientRect();
      const row = rowOf(choice(name));
      const end = sidePanel().right - EDGE - (name === "Preset" ? 34 : 0);

      expect.soft(label.left - sidePanel().left, name).toBeCloseTo(EDGE, 0);
      expect.soft(end - button.right, name).toBeCloseTo(0, 0);
      expect.soft(middleOf(label), name).toBeCloseTo(middleOf(button), 0);
      expect.soft(button.height, name).toBeGreaterThanOrEqual(TARGET);
      expect.soft(getComputedStyle(row).minBlockSize, name).toBe("60px");
      expect.soft(getComputedStyle(row).borderBottomWidth, name).toBe("1px");
    }
    expect(page.getByRole("combobox").elements()).toHaveLength(
      PAGED_CHOICES[tab].length,
    );
  });

  test("does the same for a long strip", async () => {
    await openSheet();
    await choose("Reading mode", "Long strip");
    if (tab === "Controls") {
      await showReadingSettingsTab("Controls");
      await choose("Speed", "Set speed");
    }

    await expectChoicesDrawnAsRows(tab, STRIP_CHOICES[tab]);
  });
});

test("sets a choice's label at 16px and its words at 14px in a filled round button", async () => {
  await openSheet();

  const label = getComputedStyle(labelOf("Page layout"));
  const button = getComputedStyle(choice("Page layout"));

  expect([label.fontSize, label.fontWeight]).toEqual(["16px", "400"]);
  expect(button.fontSize).toBe("14px");
  expect(button.borderTopWidth).toBe("0px");
  expect(Number.parseFloat(button.borderRadius)).toBeGreaterThanOrEqual(
    TARGET / 2,
  );
  expect(button.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(
    getComputedStyle(
      asElement(choice("Page layout").querySelector("[data-icon]")),
    ).color,
  ).toBe(button.color);
});

test("puts a choice's line under the divider and reads it with the choice", async () => {
  await openSheet();
  await choose("Apply to", "This series");

  const line = page.getByText("For Sample Series only.", { exact: true });
  const style = getComputedStyle(asElement(line.element()));

  expect(line.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    rowOf(choice("Apply to")).getBoundingClientRect().bottom,
  );
  expect([style.fontSize, style.lineHeight]).toEqual(["13px", "18px"]);
  await expect
    .element(page.getByRole("combobox", { name: "Apply to" }))
    .toHaveAccessibleDescription("For Sample Series only.");
});

const LARGE_TEXT_SIZES = [
  [1.3, PHONE],
  [2, PHONE],
  [1, NARROW],
  [1.3, NARROW],
  [2, NARROW],
] as const;

test.each(LARGE_TEXT_SIZES)(
  "never breaks a word of a tap zone tile at %sx text in %o",
  async (scale, size) => {
    await openSheet({ scale, size });
    await showReadingSettingsTab("Controls");
    await choose("Tap zones", "Custom");
    const tiles = page
      .getByRole("list", { name: "Tap zone preview" })
      .getByRole("listitem");

    for (const tile of tiles.elements()) {
      const words = asElement(tile.lastElementChild);
      const lines = Math.round(
        words.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(words).lineHeight),
      );
      expect
        .soft(lines, words.textContent)
        .toBeLessThanOrEqual(words.textContent.trim().split(" ").length);
      expect.soft(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth);
    }
  },
);

test.each(LARGE_TEXT_SIZES)(
  "keeps Save preset beside the preset at %sx text in %o",
  async (scale, size) => {
    await openSheet({ scale, size });
    const preset = choice("Preset").getBoundingClientRect();
    const save = page
      .getByRole("button", { name: "Save preset" })
      .element()
      .getBoundingClientRect();

    expect(middleOf(save)).toBeCloseTo(middleOf(preset), 0);
    expect(save.left).toBeGreaterThanOrEqual(preset.right - 4);
  },
);

test.each(LARGE_TEXT_SIZES)(
  "wraps a long choice inside its button and keeps its label whole at %sx text in %o",
  async (scale, size) => {
    await openSheet({ scale, size });

    for (const name of PAGED_CHOICES.Page) {
      const button = choice(name);
      const box = button.getBoundingClientRect();
      const label = labelOf(name);
      const lineHeight = Number.parseFloat(getComputedStyle(label).lineHeight);

      expect
        .soft(button.scrollWidth, name)
        .toBeLessThanOrEqual(button.clientWidth);
      expect
        .soft(button.scrollHeight, name)
        .toBeLessThanOrEqual(button.clientHeight);
      expect.soft(box.left, name).toBeGreaterThanOrEqual(sheet().left + EDGE);
      expect.soft(box.right, name).toBeLessThanOrEqual(sheet().right - EDGE);
      expect
        .soft(label.getBoundingClientRect().height, name)
        .toBeCloseTo(lineHeight, 0);
    }
  },
);

describe("with the phone's own text at twice its size", () => {
  test("puts a choice on its own line under its label", async () => {
    await openSheet({ phoneScale: 2 });

    for (const name of ["Reading mode", "Page layout"]) {
      const button = choice(name).getBoundingClientRect();

      expect
        .soft(button.top, name)
        .toBeGreaterThanOrEqual(labelOf(name).getBoundingClientRect().bottom);
      expect.soft(button.right, name).toBeCloseTo(sheet().right - EDGE, 0);
    }
  });

  test("stands the tap zones one under the other", async () => {
    await openSheet({ phoneScale: 2 });
    await showReadingSettingsTab("Controls");
    await choose("Tap zones", "Custom");
    const tiles = page
      .getByRole("list", { name: "Tap zone preview" })
      .getByRole("listitem")
      .elements()
      .map((tile) => tile.getBoundingClientRect());

    expect(tiles).toHaveLength(3);
    for (const [index, tile] of tiles.slice(1).entries()) {
      expect
        .soft(tile.top)
        .toBeGreaterThanOrEqual(tiles[index]?.bottom ?? Infinity);
    }
  });
});

test.each([1, 2])(
  "keeps a long preset's name on one line at %sx text while it is tried",
  async (scale) => {
    await openSheet({ scale, savedPreset: LONG_PRESET });
    const rowHeight = () => rowOf(choice("Preset")).clientHeight;
    const before = rowHeight();

    await choose("Preset", LONG_PRESET);

    const button = choice("Preset").getBoundingClientRect();
    const remove = page.getByRole("button", { name: "Delete preset" });
    await expect.element(remove).toBeVisible();
    expect(
      remove.element().getBoundingClientRect().left,
    ).toBeGreaterThanOrEqual(button.right - 4);
    expect(rowHeight()).toBe(before);
  },
);

test("greys out My pace in the menu when the series has no pace to follow", async () => {
  await openSheet({ canUseMyPace: false });
  await choose("Reading mode", "Long strip");
  await showReadingSettingsTab("Controls");
  await page.getByRole("combobox", { name: "Speed", exact: true }).click();

  await expect
    .element(page.getByRole("option", { name: "My pace" }))
    .toHaveAttribute("aria-disabled", "true");
  await expect
    .element(page.getByRole("option", { name: "Set speed" }))
    .not.toHaveAttribute("aria-disabled", "true");
});

test("offers the background as three named colours, one of them chosen", async () => {
  await openSheet();
  const colours = page.getByRole("radiogroup", { name: "Background" });
  const chosen = (name: string) => colours.getByRole("radio", { name });

  expect(
    colours
      .getByRole("radio")
      .elements()
      .map((colour) => colour.getAttribute("aria-label")),
  ).toEqual(["Black", "Grey", "White"]);
  for (const colour of colours.getByRole("radio").elements()) {
    const { width, height } = colour.getBoundingClientRect();
    expect(width).toBeGreaterThanOrEqual(TARGET);
    expect(height).toBeGreaterThanOrEqual(TARGET);
    expect(colour.textContent.trim()).toBe("");
  }

  await chosen("Grey").click();
  await expect.element(chosen("Grey")).toBeChecked();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(chosen("White")).toBeChecked();
  await expect.element(chosen("White")).toHaveFocus();
  await expect.element(chosen("Grey")).not.toBeChecked();
});

test("puts each light slider at the end of its row", async () => {
  await openSheet();

  for (const name of ["Brightness", "Warmth"]) {
    const slider = asElement(
      page
        .getByRole("slider", { name })
        .element()
        .closest("[data-slider-root]"),
    ).getBoundingClientRect();
    const label = asElement(
      page.getByText(name, { exact: true }).element(),
    ).getBoundingClientRect();

    expect(label.left - sheet().left).toBeCloseTo(EDGE, 0);
    expect(sheet().right - slider.right).toBeCloseTo(EDGE, 0);
    expect(slider.width).toBeCloseTo(SLIDER, 0);
    expect(middleOf(label)).toBeCloseTo(middleOf(slider), 0);
  }
});

test.each([
  ["phone", PHONE],
  ["tablet", TABLET],
])(
  "lists Controls in one run on a %s, without the headings Pages and Screen",
  async (_device, size) => {
    await openSheet({ size });
    await showReadingSettingsTab("Controls");
    await choose("Tap zones", "Custom");

    expect(page.getByRole("heading", { level: 3 }).elements()).toHaveLength(0);
    expect(
      inDocumentOrder([
        choice("Apply to"),
        choice("Controls"),
        choice("Tap zones"),
        choice("Left"),
        choice("Middle"),
        choice("Right"),
        page.getByRole("list", { name: "Tap zone preview" }).element(),
        choice("Page turn"),
        page.getByRole("button", { name: "Replay page turn" }).element(),
        page.getByRole("switch", { name: "Volume keys turn pages" }).element(),
        page.getByRole("switch", { name: "Keep the screen on" }).element(),
      ]),
    ).toBe(true);
    await expect
      .element(page.getByRole("combobox", { name: "Left", exact: true }))
      .toHaveAccessibleDescription("Choose an action to swap its position.");
  },
);

test("replays the page turn from a row with the small page at its end", async () => {
  await openSheet();
  await showReadingSettingsTab("Controls");
  const replay = asElement(
    page.getByRole("button", { name: "Replay page turn" }).element(),
  );
  const box = replay.getBoundingClientRect();
  const preview = asElement(
    replay.querySelector("[data-page-turn-preview]"),
  ).getBoundingClientRect();

  expect(box.left - sheet().left).toBeCloseTo(EDGE, 0);
  expect(sheet().right - box.right).toBeCloseTo(EDGE, 0);
  expect(box.height).toBeCloseTo(ROW, 0);
  expect(box.right).toBeCloseTo(preview.right, 0);
  expect([preview.width, preview.height]).toEqual([TARGET, TARGET]);
});

test("puts Lock progress first in Session, then the timer, its buttons and the end of a book", async () => {
  await openSheet({ isLocked: false });
  await showReadingSettingsTab("Session");

  expect(
    inDocumentOrder([
      page.getByRole("switch", { name: "Lock progress" }).element(),
      page.getByText("Reading timer", { exact: true }).element(),
      page.getByRole("progressbar", { name: "Time remaining" }).element(),
      choice("Duration"),
      page.getByRole("button", { name: "Start", exact: true }).element(),
      page.getByRole("button", { name: "Reset", exact: true }).element(),
      page.getByText("When time is up, your book stays open.").element(),
      page.getByRole("heading", { name: "End of a book" }).element(),
      page.getByRole("switch", { name: "Skip Up next" }).element(),
    ]),
  ).toBe(true);
});

test("says under Lock progress which page is saved while it is on", async () => {
  await openSheet({ isLocked: false });
  await showReadingSettingsTab("Session");
  const lock = page.getByRole("switch", { name: "Lock progress" });

  await expect
    .element(lock)
    .toHaveAccessibleDescription(
      "Browse without saving progress. Unlock to return to where you were.",
    );
  await lock.click();
  await expect
    .element(lock)
    .toHaveAccessibleDescription(
      `Saved at page ${String(SAVED_PAGE)}. Browse freely. Unlock to return.`,
    );
});

test.each([
  ["macos", PHONE],
  ["linux", PHONE],
] as const)("keeps %s's own rows at this width", async (platform, size) => {
  await openSheet({ platform, size, isLocked: true });

  await expect
    .element(page.getByRole("group", { name: "Background", exact: true }))
    .toHaveAttribute("data-slot", "toggle-group");
  await showReadingSettingsTab("Controls");
  await expect
    .element(page.getByRole("heading", { name: "Pages", level: 3 }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("heading", { name: "Screen", level: 3 }))
    .toBeInTheDocument();
  await showReadingSettingsTab("Session");
  await expect
    .element(page.getByRole("switch", { name: "Lock progress" }))
    .toHaveAccessibleDescription(
      "Browse without saving progress. Unlock to return to where you were.",
    );
  expect(
    page.getByText("When time is up, your book stays open.").elements(),
  ).toHaveLength(0);
});
