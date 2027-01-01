import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
  type Platform,
} from "#lib/ipc/bindings.ts";
import { followFontScale, SYSTEM_FONT_SCALE } from "#lib/page/display-modes.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { LARGE_TEXT_SCALE } from "#lib/page/text-scale.svelte.ts";

import ViewOptions from "./ViewOptions.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const LARGE_DETENT = 0.92;
const MORE_BUTTON = { right: 20, top: 24, size: 44 };

function addMoreButton(): HTMLButtonElement {
  const more = document.createElement("button");
  more.setAttribute("aria-label", "More for the library");
  Object.assign(more.style, {
    position: "fixed",
    top: `${String(MORE_BUTTON.top)}px`,
    right: `${String(MORE_BUTTON.right)}px`,
    width: `${String(MORE_BUTTON.size)}px`,
    height: `${String(MORE_BUTTON.size)}px`,
  });
  document.body.append(more);
  return more;
}

async function openOn(
  platform: Platform,
  size = PHONE,
  view: LibraryView = DEFAULT_LIBRARY_VIEW,
) {
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  const returnFocusTo = size === PHONE ? null : addMoreButton();
  await render(ViewOptions, {
    view,
    coversDrawn: 3,
    mostThatFit: 3,
    hasCategories: true,
    onChoose: () => undefined,
    isOpen: true,
    showsButton: false,
    returnFocusTo,
  });
}

function boxOf(element: Element): DOMRect {
  return element.getBoundingClientRect();
}

function groupAfter(heading: string): HTMLElement {
  const title = page.getByRole("heading", { name: heading, exact: true });
  const group = title.element().nextElementSibling;
  if (!(group instanceof HTMLElement)) {
    throw new Error(`no group follows ${heading}`);
  }
  return group;
}

beforeEach(() => {
  document.body.replaceChildren();
});

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  document.documentElement.style.removeProperty(SYSTEM_FONT_SCALE);
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.contrast;
  delete document.documentElement.dataset.transparency;
  document.body.replaceChildren();
});

test("raises View options to the large detent on a grouped ground on an iPhone", async () => {
  await openOn("ios");

  const sheet = page.getByRole("dialog").element();

  expect(Math.round(boxOf(sheet).height)).toBe(
    Math.round(PHONE.height * LARGE_DETENT),
  );
  expect(sheet.getAttribute("data-ground")).toBe("grouped");
  expect(getComputedStyle(sheet).backgroundColor).toBe("rgb(242, 242, 247)");
});

test("puts a Close circle beside a centred title, without a Done button, on an iPhone", async () => {
  await openOn("ios");

  const close = boxOf(page.getByRole("button", { name: "Close" }).element());
  const title = boxOf(
    page.getByRole("heading", { name: "View options" }).element(),
  );

  expect(close.right).toBeLessThanOrEqual(title.left);
  expect(Math.abs(title.left + title.width / 2 - PHONE.width / 2)).toBeLessThan(
    1,
  );
  expect(close.width).toBe(close.height);
  await expect
    .element(page.getByRole("button", { name: "Done" }))
    .not.toBeInTheDocument();
});

test("draws Layout, the library page and the covers as inset groups on an iPhone", async () => {
  await openOn("ios");

  const sheetBox = boxOf(page.getByRole("dialog").element());

  for (const heading of ["Layout", "On the library page", "Show on covers"]) {
    const title = page.getByRole("heading", { name: heading, exact: true });
    const titleStyle = getComputedStyle(title.element());
    const group = groupAfter(heading);
    const box = boxOf(group);
    const style = getComputedStyle(group);

    expect(
      boxOf(title.element()).left +
        parseFloat(titleStyle.paddingLeft) -
        sheetBox.left,
    ).toBe(32);
    expect(titleStyle.fontWeight).toBe("590");
    expect(box.left - sheetBox.left).toBe(16);
    expect(sheetBox.right - box.right).toBe(16);
    expect(style.borderRadius).toBe("26px");
    expect(style.backgroundColor).toBe("rgb(255, 255, 255)");
  }
});

test("stacks a row's label over its control in the Layout group on an iPhone", async () => {
  await openOn("ios");

  const label = boxOf(
    page.getByText("Covers per row", { exact: true }).element(),
  );
  const control = boxOf(
    page.getByRole("radiogroup", { name: "Covers per row" }).element(),
  );

  expect(control.top).toBeGreaterThanOrEqual(label.bottom);
});

test("draws the Android phone's sheet with no Done button and no Close but its handle, left by its handle or scrim", async () => {
  await openOn("android");

  await expect
    .element(page.getByRole("button", { name: "Done" }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Close" }))
    .toHaveAttribute("data-sheet-handle");
  expect(
    page.getByRole("dialog").element().getAttribute("data-ground"),
  ).toBeNull();
});

test("draws the Display choices as labels alone in one row on an iPhone", async () => {
  await openOn("ios");

  const display = page.getByRole("radiogroup", { name: "Display" }).element();
  const tops = [...display.querySelectorAll("[role=radio]")].map(
    (segment) => segment.getBoundingClientRect().top,
  );

  expect(display.querySelectorAll("svg")).toHaveLength(0);
  expect(new Set(tops).size).toBe(1);
});

test("opens View options on an iPad as a popover under the More button, lined up with its right edge", async () => {
  await openOn("ios", TABLET);

  const popover = page.getByRole("dialog").element();
  const more = boxOf(
    page.getByRole("button", { name: "More for the library" }).element(),
  );

  expect(boxOf(popover).width).toBe(360);
  await expect.poll(() => Math.round(boxOf(popover).right)).toBe(more.right);
  await expect
    .poll(() => Math.round(boxOf(popover).top))
    .toBeGreaterThanOrEqual(more.bottom);
});

test("draws the iPad's View options popover on a 38 radius glass fill with a deep shadow and no edge", async () => {
  await openOn("ios", TABLET);

  const style = getComputedStyle(page.getByRole("dialog").element());

  expect(style.borderRadius).toBe("38px");
  expect(style.borderTopWidth).toBe("0px");
  expect(style.backgroundColor).toBe("rgba(255, 255, 255, 0.85)");
  expect(style.backdropFilter).toContain("blur(30px)");
  expect(style.backdropFilter).toContain("saturate(1.8)");
  expect(style.boxShadow).toContain("0px 8px 48px");
});

test("pads the iPad's View options popover 20 above and 6 below, with 16 beside its words", async () => {
  await openOn("ios", TABLET);

  const popover = page.getByRole("dialog").element();
  const style = getComputedStyle(popover);
  const title = page.getByRole("heading", { name: "View options" });

  expect([style.paddingTop, style.paddingBottom]).toEqual(["20px", "6px"]);
  expect([style.paddingLeft, style.paddingRight]).toEqual(["0px", "0px"]);
  expect(style.rowGap).toBe("14px");
  expect(
    boxOf(title.element()).left +
      parseFloat(getComputedStyle(title.element()).paddingLeft) -
      boxOf(popover).left,
  ).toBe(16);
});

test("sets the iPad popover's title as a 17 semibold headline and its sections as 13 footnotes", async () => {
  await openOn("ios", TABLET);

  const title = getComputedStyle(
    page.getByRole("heading", { name: "View options" }).element(),
  );
  const section = getComputedStyle(
    page.getByRole("heading", { name: "Layout", exact: true }).element(),
  );

  expect([title.fontSize, title.fontWeight]).toEqual(["17px", "600"]);
  expect([section.fontSize, section.fontWeight]).toEqual(["13px", "590"]);
});

test("keeps the iPad popover's switch rows inside it, padded 16 at their end", async () => {
  await openOn("ios", TABLET);

  const popover = boxOf(page.getByRole("dialog").element());
  const unread = page.getByRole("switch", { name: "Unread count" }).element();

  expect(boxOf(unread).right).toBeLessThanOrEqual(popover.right);
  expect(getComputedStyle(unread).paddingRight).toBe("16px");
});

const POPOVER_FILLS = [
  {
    mode: "light",
    theme: "light",
    fill: "rgba(255, 255, 255, 0.85)",
    blur: "blur(30px)",
  },
  {
    mode: "dark",
    theme: "dark",
    fill: "rgba(26, 26, 26, 0.8)",
    blur: "blur(30px)",
  },
  {
    mode: "light with Increase Contrast",
    theme: "light",
    contrast: "more",
    fill: "rgba(255, 255, 255, 0.94)",
    blur: "blur(30px)",
  },
  {
    mode: "dark with Increase Contrast",
    theme: "dark",
    contrast: "more",
    fill: "rgb(14, 14, 14)",
    blur: "blur(30px)",
  },
  {
    mode: "light with Reduce Transparency",
    theme: "light",
    transparency: "reduced",
    fill: "rgb(242, 242, 243)",
    blur: "blur(0px)",
  },
  {
    mode: "dark with Reduce Transparency",
    theme: "dark",
    transparency: "reduced",
    fill: "rgb(20, 20, 20)",
    blur: "blur(0px)",
  },
] as const;

for (const { mode, ...look } of POPOVER_FILLS) {
  test(`fills the iPad's View options popover for ${mode}`, async () => {
    await openOn("ios", TABLET);
    const root = document.documentElement;
    root.dataset.theme = look.theme;
    if ("contrast" in look) {
      root.dataset.contrast = look.contrast;
    }
    if ("transparency" in look) {
      root.dataset.transparency = look.transparency;
    }

    const style = getComputedStyle(page.getByRole("dialog").element());

    await expect.poll(() => style.backgroundColor).toBe(look.fill);
    expect(style.backdropFilter).toContain(look.blur);
  });
}

test("draws the iPad popover's choice labels as 15 regular subheads and its switch titles as 17 regular body", async () => {
  await openOn("ios", TABLET);

  const typeOf = (name: string) => {
    const style = getComputedStyle(
      page.getByText(name, { exact: true }).element(),
    );
    return [style.fontSize, style.fontWeight, style.letterSpacing];
  };

  for (const label of ["Display", "Covers per row", "Group by"]) {
    expect(typeOf(label)).toEqual(["15px", "400", "-0.23px"]);
  }
  expect(typeOf("Unread count")).toEqual(["17px", "400", "-0.43px"]);
});

test("keeps the page's switches under no heading of their own in the iPad popover", async () => {
  await openOn("ios", TABLET);

  const heading = page
    .getByRole("heading", { name: "On the library page" })
    .element();
  const section = heading.parentElement;
  const firstSwitch = page
    .getByRole("switch", { name: "Item counts" })
    .element();

  expect([boxOf(heading).width, boxOf(heading).height]).toEqual([1, 1]);
  expect(boxOf(firstSwitch).top).toBe(section?.getBoundingClientRect().top);
});

const OWN_TRACKING = {
  android: { title: "normal", heading: "0.1px", label: "0.15px" },
  linux: { title: "normal", heading: "normal", label: "normal" },
  macos: { title: "normal", heading: "normal", label: "normal" },
  windows: { title: "normal", heading: "normal", label: "normal" },
} as const;

const OWN_RADIUS = {
  android: "12px",
  linux: "18px",
  macos: "10px",
  windows: "8px",
} as const;
/** Linux's popover stands on a ring in its shadow. */
const OWN_EDGE = {
  android: "1px",
  linux: "0px",
  macos: "1px",
  windows: "1px",
} as const;

for (const platform of ["android", "linux", "macos", "windows"] as const) {
  test(`keeps ${platform}'s View options popover on its own surface at a tablet's width`, async () => {
    await openOn(platform, TABLET);

    const popover = page.getByRole("dialog").element();
    const style = getComputedStyle(popover);
    const textOf = (element: Element) => {
      const type = getComputedStyle(element);
      return [type.fontSize, type.fontWeight, type.letterSpacing];
    };

    expect(style.borderRadius).toBe(OWN_RADIUS[platform]);
    expect(style.borderTopWidth).toBe(OWN_EDGE[platform]);
    expect(style.backdropFilter).not.toContain("saturate");
    expect(style.boxShadow).not.toContain("48px");
    expect([
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
    ]).toEqual(["16px", "18px", "18px", "18px"]);
    expect(style.rowGap).toBe("12px");
    expect(
      boxOf(page.getByRole("heading", { name: "View options" }).element())
        .width,
    ).toBe(popover.clientWidth - 36);
    expect(
      textOf(page.getByRole("heading", { name: "View options" }).element()),
    ).toEqual(["17px", "700", OWN_TRACKING[platform].title]);
    expect(
      textOf(
        page.getByRole("heading", { name: "Layout", exact: true }).element(),
      ),
    ).toEqual(["14px", "600", OWN_TRACKING[platform].heading]);
    expect(
      textOf(page.getByText("Display", { exact: true }).element()),
    ).toEqual(["16px", "500", OWN_TRACKING[platform].label]);
  });
}

const ANDROID_SHEET_TOP_GAP = 60;
const ANDROID_SETTING_ROW_HEIGHT = 48;

function radiosOf(group: string): Locator {
  return page.getByRole("radiogroup", { name: group }).getByRole("radio");
}

async function expectRadios(group: string, names: string[]): Promise<void> {
  await expect.element(radiosOf(group)).toHaveLength(names.length);
  for (const name of names) {
    await expect
      .element(radiosOf(group).getByText(name, { exact: true }).first())
      .toBeInTheDocument();
  }
}

test("fits the View options sheet to its content at the bottom on an Android phone", async () => {
  await openOn("android");

  const sheet = page.getByRole("dialog").element();

  await expect.poll(() => boxOf(sheet).bottom).toBe(PHONE.height);
  expect(boxOf(sheet).top).toBeGreaterThanOrEqual(ANDROID_SHEET_TOP_GAP);
});

test("draws Group by with its four options on their own line on an Android phone", async () => {
  await openOn("android");

  await expectRadios("Group by", ["None", "Category", "Folder", "Creator"]);
  const groupLabel = boxOf(
    page.getByText("Group by", { exact: true }).element(),
  );
  const groups = boxOf(
    page.getByRole("radiogroup", { name: "Group by" }).element(),
  );

  expect(groups.top).toBeGreaterThanOrEqual(groupLabel.bottom);
});

test("draws Display as one row of three options on an Android phone", async () => {
  await openOn("android");

  await expectRadios("Display", ["Grid", "Compact", "List"]);
  const displayLabel = boxOf(
    page.getByText("Display", { exact: true }).element(),
  );
  const display = boxOf(
    page.getByRole("radiogroup", { name: "Display" }).element(),
  );

  expect(display.left).toBeGreaterThanOrEqual(displayLabel.right);
  expect(
    Math.abs(
      display.top +
        display.height / 2 -
        (displayLabel.top + displayLabel.height / 2),
    ),
  ).toBeLessThan(1);
  expect(display.height).toBeLessThanOrEqual(ANDROID_SETTING_ROW_HEIGHT);
});

test("moves Display and Covers per row under their names once the text grows large on an Android phone", async () => {
  await openOn("android");
  const display = page.getByRole("radiogroup", { name: "Display" }).element();
  const coversPerRow = page
    .getByRole("radiogroup", { name: "Covers per row" })
    .element();
  const displayLabel = page.getByText("Display", { exact: true }).element();
  const coversLabel = page
    .getByText("Covers per row", { exact: true })
    .element();
  const gapUnderName = (group: Element, label: Element): number =>
    boxOf(group).top - boxOf(label).bottom;
  await expect.poll(() => gapUnderName(display, displayLabel)).toBeLessThan(0);

  document.documentElement.style.setProperty(
    "--text-scale",
    String(LARGE_TEXT_SCALE),
  );

  await expect
    .poll(() =>
      Math.min(
        gapUnderName(display, displayLabel),
        gapUnderName(coversPerRow, coversLabel),
      ),
    )
    .toBeGreaterThanOrEqual(0);
  expect(boxOf(display).width).toBeCloseTo(boxOf(coversPerRow).width, 0);
});

test("moves Display and Covers per row under their names and back as Android's font size changes with View options open", async () => {
  await openOn("android");
  const display = page.getByRole("radiogroup", { name: "Display" }).element();
  const coversPerRow = page
    .getByRole("radiogroup", { name: "Covers per row" })
    .element();
  const displayLabel = page.getByText("Display", { exact: true }).element();
  const coversLabel = page
    .getByText("Covers per row", { exact: true })
    .element();
  const gapsUnderNames = (): number[] => [
    boxOf(display).top - boxOf(displayLabel).bottom,
    boxOf(coversPerRow).top - boxOf(coversLabel).bottom,
  ];
  await expect.poll(() => Math.max(...gapsUnderNames())).toBeLessThan(0);

  followFontScale(LARGE_TEXT_SCALE);
  await expect
    .poll(() => Math.min(...gapsUnderNames()))
    .toBeGreaterThanOrEqual(0);
  followFontScale(1);

  await expect.poll(() => Math.max(...gapsUnderNames())).toBeLessThan(0);
  await expect.element(page.getByRole("dialog")).toBeVisible();
});

test("offers Stack series covers on an Android phone", async () => {
  await openOn("android");

  await expect
    .element(page.getByText("Stack series covers", { exact: true }))
    .toBeVisible();
});

test("leaves the desktop-only switches out of View options and shows the covers marks on an Android phone", async () => {
  await openOn("android");

  for (const name of [
    "On the library page",
    "Item counts",
    "Continue reading row",
  ]) {
    await expect
      .element(page.getByText(name, { exact: true }))
      .not.toBeInTheDocument();
  }
  const heading = page.getByRole("heading", {
    name: "Show on covers",
    exact: true,
  });
  await expect.element(heading).toBeVisible();
  await expect
    .poll(() => boxOf(heading.element()).bottom)
    .toBeLessThanOrEqual(PHONE.height);
});

test("keeps every display and grouping option on a Windows window", async () => {
  await openOn("windows", TABLET);

  await expectRadios("Display", ["Grid", "Compact", "Covers", "List"]);
  await expectRadios("Group by", ["None", "Category", "Folder", "Creator"]);
  await expect
    .element(page.getByText("Item counts", { exact: true }))
    .toBeVisible();
});

const SAVED_ON_A_WIDER_WINDOW: LibraryView = {
  ...DEFAULT_LIBRARY_VIEW,
  display: "covers",
  groupBy: "creator",
};

async function expectOneChecked(group: string, name: string): Promise<void> {
  const radios = page.getByRole("radiogroup", { name: group });

  await expect
    .element(radios.getByRole("radio", { checked: true }))
    .toHaveLength(1);
  await expect
    .element(radios.getByRole("radio", { name, checked: true }))
    .toBeInTheDocument();
}

test("checks Grid and Creator on an Android phone for a view saved with Covers and Creator", async () => {
  await openOn("android", PHONE, SAVED_ON_A_WIDER_WINDOW);

  await expectOneChecked("Display", "Grid");
  await expectOneChecked("Group by", "Creator");
});

for (const [platform, size] of [
  ["android", TABLET],
  ["ios", PHONE],
  ["windows", TABLET],
  ["macos", TABLET],
] as const) {
  test(`checks Covers and Creator as saved on ${platform} at ${String(size.width)}px`, async () => {
    await openOn(platform, size, SAVED_ON_A_WIDER_WINDOW);

    await expectOneChecked("Display", "Covers");
    await expectOneChecked("Group by", "Creator");
  });
}

test("offers the volume and chapter counts under Show on covers on android, off, right after the unread count", async () => {
  await openOn("android");

  const unread = page.getByText("Unread count", { exact: true }).element();
  const language = page.getByText("Language", { exact: true }).element();
  const counts = page
    .getByRole("switch", { name: "Volumes and chapters" })
    .element();
  expect(counts.getAttribute("aria-checked")).toBe("false");
  expect(
    unread.compareDocumentPosition(counts) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    counts.compareDocumentPosition(language) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

for (const platform of ["ios", "macos", "windows", "linux"] as const) {
  test(`leaves the volume and chapter counts out of Show on covers on ${platform}`, async () => {
    await openOn(platform);

    await expect
      .element(page.getByText("Unread count", { exact: true }))
      .toBeVisible();
    await expect
      .element(page.getByText("Volumes and chapters", { exact: true }))
      .not.toBeInTheDocument();
  });
}
