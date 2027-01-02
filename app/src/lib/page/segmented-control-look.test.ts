import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import { followDisplayModes } from "./display-modes";
import { followCorePlatform } from "./platform";
import SegmentedControl from "./SegmentedControl.svelte";

const ANDROID_PHONE = { width: 390, height: 844 };
const ANDROID_TABLET = { width: 820, height: 1180 };
const DESKTOP = { width: 1280, height: 800 };

const OPTIONS = ["light", "dark", "system"] as const;

const LABELS = {
  light: () => "Light",
  dark: () => "Dark",
  system: () => "System",
};

async function renderThemeChoice(
  chosen: (typeof OPTIONS)[number] = "dark",
  isSetupRow = false,
  size: "small" | "regular" = "regular",
): Promise<void> {
  document.documentElement.dataset.theme = "light";
  const heading = document.createElement("h2");
  heading.id = "theme-heading";
  heading.textContent = "Theme";
  document.body.append(heading);
  await render(SegmentedControl<(typeof OPTIONS)[number]>, {
    options: OPTIONS,
    labels: LABELS,
    chosen,
    isSetupRow,
    size,
    labelledBy: "theme-heading",
    onChoose: () => undefined,
  });
}

function asElement(element: Element): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the segmented control drew no element");
  }
  return element;
}

function segment(name: string): HTMLElement {
  return asElement(page.getByRole("radio", { name }).element());
}

function track(): HTMLElement {
  return asElement(page.getByRole("radiogroup", { name: "Theme" }).element());
}

afterEach(() => {
  document.body.style.inlineSize = "";
  delete document.documentElement.dataset.textSize;
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  followDisplayModes({ contrast: undefined, transparency: undefined });
  document.body.replaceChildren();
});

test("draws iOS's capsule track with a raised pill under the chosen option", async () => {
  followCorePlatform("ios");
  await renderThemeChoice();

  const chosen = getComputedStyle(segment("Dark"));

  expect(track().getBoundingClientRect().height).toBeCloseTo(32, 0);
  expect(getComputedStyle(track()).backgroundColor).toBe(
    "rgba(118, 118, 128, 0.12)",
  );
  expect(segment("Dark").getBoundingClientRect().height).toBeCloseTo(28, 0);
  expect(chosen.backgroundColor).toBe("rgb(255, 255, 255)");
  expect(chosen.fontWeight).toBe("590");
  expect(chosen.fontSize).toBe("13px");
});

test("deepens Android's chosen segment under high contrast", async () => {
  followCorePlatform("android");
  followDisplayModes({ contrast: "high", transparency: undefined });

  await renderThemeChoice();

  expect(getComputedStyle(segment("Dark")).backgroundColor).toBe(
    "rgb(0, 42, 24)",
  );
  expect(getComputedStyle(segment("Dark")).color).toBe("rgb(172, 231, 195)");
});

test("draws Android's connected buttons with the chosen one filled", async () => {
  followCorePlatform("android");
  await renderThemeChoice();

  const chosen = getComputedStyle(segment("Dark"));
  const other = getComputedStyle(segment("Light"));

  expect(segment("Light").getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(getComputedStyle(track()).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(chosen.backgroundColor).toBe("rgb(50, 106, 77)");
  expect(chosen.color).toBe("rgb(230, 255, 237)");
  expect(chosen.borderTopLeftRadius).toBe("20px");
  expect(other.backgroundColor).toBe("rgb(233, 240, 232)");
  expect(other.color).toBe("rgb(88, 97, 90)");
  expect(
    segment("Dark").getBoundingClientRect().left -
      segment("Light").getBoundingClientRect().right,
  ).toBeCloseTo(2, 0);
});

function spareAround(name: string): number {
  const label = segment(name).querySelector(":scope > span");
  if (label === null) {
    throw new Error(`the ${name} segment drew no label`);
  }
  return (
    segment(name).getBoundingClientRect().width -
    label.getBoundingClientRect().width
  );
}

test("sizes an Android phone's connected buttons to their names with 16 either side, sharing the row's spare width", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice();

  const spare = ["Light", "Dark", "System"].map(spareAround);

  expect(getComputedStyle(segment("Light")).paddingInlineStart).toBe("16px");
  expect(getComputedStyle(segment("System")).paddingInlineEnd).toBe("16px");
  expect(spare[1]).toBeCloseTo(spare[0] ?? 0, 0);
  expect(spare[2]).toBeCloseTo(spare[0] ?? 0, 0);
  expect(spare[0]).toBeGreaterThan(32);
});

function labelsWidth(): number {
  return ["Light", "Dark", "System"]
    .map(
      (name) =>
        segment(name).querySelector(":scope > span")?.getBoundingClientRect()
          .width ?? 0,
    )
    .reduce((sum, width) => sum + width, 0);
}

const REFIT_FRAMES = 6;

async function squeezeTo(width: number): Promise<void> {
  document.body.style.inlineSize = `${String(width)}px`;
  for (let frame = 0; frame < REFIT_FRAMES; frame += 1) {
    await new Promise((settled) => requestAnimationFrame(settled));
  }
}

function rowsOfThemeChoice(): number {
  return new Set(
    ["Light", "Dark", "System"].map(
      (name) => segment(name).getBoundingClientRect().top,
    ),
  ).size;
}

test("keeps a tight Android phone row on one line while 12 still fits either side of each name", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice();
  const labels = labelsWidth();

  await squeezeTo(labels + 3 * 2 * 12 + 2 * 2 + 1);

  expect(rowsOfThemeChoice()).toBe(1);
  expect(segment("Light").getBoundingClientRect().height).toBeCloseTo(40, 0);
  await expect
    .poll(() => getComputedStyle(segment("System")).paddingInlineStart)
    .toBe("12px");
  expect(spareAround("System")).toBeGreaterThanOrEqual(24);
});

test("wraps an Android phone row once 12 no longer fits either side of each name", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice();
  const labels = labelsWidth();

  await squeezeTo(labels + 3 * 2 * 10 + 2 * 2);

  await expect.poll(rowsOfThemeChoice).toBeGreaterThan(1);
});

function touchTargetOf(name: string): number {
  const drawn = segment(name).getBoundingClientRect().height;
  const reach = Number.parseFloat(
    getComputedStyle(segment(name), "::before").height,
  );
  return Math.max(drawn, Number.isNaN(reach) ? 0 : reach);
}

function isLabelWhole(name: string): boolean {
  const label = segment(name).querySelector(":scope > span");
  if (label === null) {
    return false;
  }
  const box = segment(name).getBoundingClientRect();
  const words = label.getBoundingClientRect();
  return words.left >= box.left && words.right <= box.right;
}

test("keeps the board's 16 either side, a 48 target and every name whole once an Android phone row wraps", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice();
  const labels = labelsWidth();

  await squeezeTo(labels + 3 * 2 * 10 + 2 * 2);
  await expect.poll(rowsOfThemeChoice).toBeGreaterThan(1);

  for (const name of ["Light", "Dark", "System"]) {
    expect(getComputedStyle(segment(name)).paddingInlineStart).toBe("16px");
    expect(getComputedStyle(segment(name)).paddingInlineEnd).toBe("16px");
    expect(touchTargetOf(name)).toBeGreaterThanOrEqual(48);
    expect(isLabelWhole(name)).toBe(true);
  }
});

function cornerRadius(element: HTMLElement): number {
  const { height } = element.getBoundingClientRect();
  return Math.min(
    Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
    height / 2,
  );
}

test("keeps the chosen segment inside iOS's track once its row wraps", async () => {
  followCorePlatform("ios");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice("light");

  await squeezeTo(labelsWidth());
  await expect.poll(rowsOfThemeChoice).toBeGreaterThan(1);

  const inset = Number.parseFloat(getComputedStyle(track()).paddingTop);
  expect(cornerRadius(track())).toBeCloseTo(
    cornerRadius(segment("Light")) + inset,
    0,
  );
});

const SHELVES = ["any", "unread", "long", "read"] as const;

const SHELF_LABELS = {
  any: () => "Any",
  unread: () => "Unread",
  long: () => "Uncategorisedbooks",
  read: () => "Read",
};

async function renderShelfChoice(): Promise<void> {
  const heading = document.createElement("h2");
  heading.id = "shelf-heading";
  heading.textContent = "Shelf";
  document.body.append(heading);
  await render(SegmentedControl<(typeof SHELVES)[number]>, {
    options: SHELVES,
    labels: SHELF_LABELS,
    chosen: "any",
    labelledBy: "shelf-heading",
    onChoose: () => undefined,
  });
}

function namePastPadding(name: string): number {
  const reserved = segment(name).querySelector(
    ':scope > span > span[aria-hidden="true"]',
  );
  if (reserved === null) {
    throw new Error(`the ${name} segment reserves no room for its name`);
  }
  const room = reserved.getBoundingClientRect();
  const box = segment(name).getBoundingClientRect();
  const style = getComputedStyle(segment(name));
  return Math.max(
    box.left + Number.parseFloat(style.paddingInlineStart) - room.left,
    room.right - (box.right - Number.parseFloat(style.paddingInlineEnd)),
  );
}

test("keeps a long word within its padding once an Android phone row of four wraps at the largest text", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  document.documentElement.dataset.textSize = "largest";
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderShelfChoice();
  const widest =
    segment("Uncategorisedbooks")
      .querySelector(":scope > span")
      ?.getBoundingClientRect().width ?? 0;

  await squeezeTo(2 * (widest + 2 * 12) + 2 + 4);

  for (const name of ["Any", "Unread", "Uncategorisedbooks", "Read"]) {
    expect(namePastPadding(name)).toBeLessThanOrEqual(0.5);
  }
});

function measuringRows(): number {
  return track().querySelectorAll(':scope > [aria-hidden="true"]').length;
}

test.each<[Platform, { width: number; height: number }]>([
  ["android", ANDROID_PHONE],
  ["linux", DESKTOP],
])("measures a second, roomier row on %s at %o", async (platform, viewport) => {
  followCorePlatform(platform);
  await page.viewport(viewport.width, viewport.height);
  await renderThemeChoice();

  expect(measuringRows()).toBe(2);
});

test.each<[Platform, { width: number; height: number }]>([
  ["android", ANDROID_TABLET],
  ["ios", ANDROID_PHONE],
  ["windows", DESKTOP],
])("measures only the one row on %s at %o", async (platform, viewport) => {
  followCorePlatform(platform);
  await page.viewport(viewport.width, viewport.height);
  await renderThemeChoice();

  expect(measuringRows()).toBe(1);
});

test("keeps an Android tablet's connected buttons unpadded and equally wide", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_TABLET.width, ANDROID_TABLET.height);
  await renderThemeChoice();

  expect(getComputedStyle(segment("Light")).paddingInlineStart).toBe("0px");
  expect(segment("System").getBoundingClientRect().width).toBeCloseTo(
    segment("Dark").getBoundingClientRect().width,
    0,
  );
});

test("rounds both outer ends of Android's connected buttons and keeps 8 inside, as Android draws them", async () => {
  followCorePlatform("android");
  await renderThemeChoice();

  const first = getComputedStyle(segment("Light"));
  const last = getComputedStyle(segment("System"));

  expect(first.borderTopLeftRadius).toBe("20px");
  expect(last.borderTopRightRadius).toBe("20px");
  expect(first.borderTopRightRadius).toBe("8px");
});

test("sets Android's small segments at 14 on a 20 line with 16 either side of the label", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  await renderThemeChoice("dark", false, "small");

  const light = getComputedStyle(segment("Light"));

  expect(light.fontSize).toBe("14px");
  expect(light.lineHeight).toBe("20px");
  expect(light.paddingInlineStart).toBe("16px");
  expect(light.paddingInlineEnd).toBe("16px");
});

function faceOf(name: string): readonly string[] {
  const face = getComputedStyle(segment(name));
  return [face.fontSize, face.lineHeight, face.paddingInlineStart];
}

test("keeps an Android tablet's small segments on the shared small face", async () => {
  await page.viewport(ANDROID_TABLET.width, ANDROID_TABLET.height);
  followCorePlatform("windows");
  await renderThemeChoice("dark", false, "small");
  const shared = faceOf("Light");
  document.body.replaceChildren();

  followCorePlatform("android");
  await renderThemeChoice("dark", false, "small");

  expect(faceOf("Light")).toEqual(shared);
});

test("draws Windows's segmented control as an outlined track of 32px segments with an accent mark under the chosen segment", async () => {
  followCorePlatform("windows");
  await renderThemeChoice("dark", true);

  const chosen = segment("Dark");
  const mark = getComputedStyle(chosen, "::after");

  expect(getComputedStyle(track()).borderTopWidth).toBe("1px");
  expect(getComputedStyle(track()).borderTopLeftRadius).toBe("4px");
  expect(chosen.getBoundingClientRect().height).toBeCloseTo(32, 0);
  expect(getComputedStyle(chosen).fontSize).toBe("14px");
  expect(mark.width).toBe("16px");
  expect(mark.height).toBe("3px");
  expect(mark.backgroundColor).toBe("rgb(47, 111, 79)");
  expect(getComputedStyle(segment("Light"), "::after").width).toBe("auto");
  expect(chosen.className).toContain("text-native-on-segment-selected");
  expect(chosen.className).toContain(
    "forced-colors:after:bg-native-on-segment-selected",
  );
});

test("keeps the shared raised segment outside the first launch on Windows", async () => {
  followCorePlatform("windows");
  await renderThemeChoice();

  expect(segment("Dark").className).toContain("bg-raised");
  expect(getComputedStyle(track()).borderTopWidth).toBe("0px");
});

test("centres Windows's accent mark under the chosen segment in right-to-left too", async () => {
  followCorePlatform("windows");
  document.documentElement.dir = "rtl";
  await renderThemeChoice("dark", true);

  const chosen = segment("Dark");
  const mark = getComputedStyle(chosen, "::after");
  const centre = chosen.getBoundingClientRect();

  expect(parseFloat(mark.insetInlineStart)).toBeCloseTo(
    (centre.width - 2) / 2,
    0,
  );
  expect(mark.translate).toBe("50%");
  document.documentElement.removeAttribute("dir");
});

const FULLY_ROUND = "3.35544e+07px";
const SEGMENT_RING = / 0px 0px 0px 1px/;

test.each(["small", "regular"] as const)(
  "draws Linux's %s segments as 28px pills in a 36px pill track",
  async (size) => {
    followCorePlatform("linux");
    await page.viewport(DESKTOP.width, DESKTOP.height);
    await renderThemeChoice("dark", false, size);

    const trackStyle = getComputedStyle(track());
    const chosen = getComputedStyle(segment("Dark"));
    const idle = getComputedStyle(segment("Light"));

    expect(track().getBoundingClientRect().height).toBe(36);
    expect(segment("Dark").getBoundingClientRect().height).toBe(28);
    expect([
      trackStyle.borderTopLeftRadius,
      chosen.borderTopLeftRadius,
      trackStyle.columnGap,
    ]).toEqual([FULLY_ROUND, FULLY_ROUND, "2px"]);
    expect([chosen.fontSize, chosen.fontWeight, idle.fontWeight]).toEqual([
      "14px",
      "600",
      "500",
    ]);
    expect(chosen.backgroundColor).toBe(
      resolvedColour("--tab-on", "backgroundColor"),
    );
    expect(chosen.boxShadow).toMatch(SEGMENT_RING);
    expect(idle.boxShadow).toBe("none");
    expect(idle.color).toBe(resolvedColour("--tab-idle-ink", "color"));
  },
);

test("pads every Linux segment alike and keeps its width when it is chosen", async () => {
  followCorePlatform("linux");
  await page.viewport(DESKTOP.width, DESKTOP.height);
  await document.fonts.load('600 14px "Geist"');
  await renderThemeChoice("dark");
  const widthsWithDark = OPTIONS.map(
    (option) => segment(LABELS[option]()).getBoundingClientRect().width,
  );
  const paddings = OPTIONS.map(
    (option) => getComputedStyle(segment(LABELS[option]())).paddingInlineStart,
  );
  document.body.replaceChildren();

  await renderThemeChoice("light");

  expect(paddings).toEqual(["14px", "14px", "14px"]);
  expect(
    OPTIONS.map(
      (option) => segment(LABELS[option]()).getBoundingClientRect().width,
    ),
  ).toEqual(widthsWithDark);
});

test("keeps the chosen first button round at its outer end on Android", async () => {
  followCorePlatform("android");
  await renderThemeChoice("light");

  const first = segment("Light");
  const style = getComputedStyle(first);
  const width = first.getBoundingClientRect().width;
  const height = first.getBoundingClientRect().height;
  const topCorners =
    parseFloat(style.borderTopLeftRadius) +
    parseFloat(style.borderTopRightRadius);
  const shrink = Math.min(1, width / topCorners);

  expect(parseFloat(style.borderTopLeftRadius) * shrink).toBeGreaterThanOrEqual(
    height / 2 - 0.5,
  );
});
