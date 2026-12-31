import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";

import { followCorePlatform } from "./platform";
import SegmentedControl from "./SegmentedControl.svelte";

const ANDROID_PHONE = { width: 390, height: 844 };
const ANDROID_TABLET = { width: 1280, height: 800 };
const ROOMY_PADDING = 12;
const TIGHT_PADDING = 8;
const ANDROID_WIDE = { width: 1440, height: 844 };
const LARGEST_TEXT_SCALE = "2";
const SPARE = 1;
const SUBPIXEL_SHORTFALL = 0.25;
const ROOM_BESIDE_NAME = 20;
const ROOM_GIVEN_UP = 40;

const OPTIONS = ["all", "unread", "bookmarked"] as const;
type Option = (typeof OPTIONS)[number];

const LABELS = {
  all: () => "All",
  unread: () => "Unread",
  bookmarked: () => "Bookmarked",
} satisfies Record<Option, () => string>;

const NAMES = Object.values(LABELS).map((label) => label());

async function renderShowChoice(
  viewport = ANDROID_PHONE,
): Promise<HTMLElement> {
  followCorePlatform("android");
  await page.viewport(viewport.width, viewport.height);
  const heading = document.createElement("h2");
  heading.id = "show-heading";
  heading.textContent = "Show";
  document.body.append(heading);
  const screen = await render(SegmentedControl<Option>, {
    options: OPTIONS,
    labels: LABELS,
    chosen: "all",
    labelledBy: "show-heading",
    size: "small",
    isFullWidth: true,
    spansLastRow: true,
    fitsOneRowByWidest: true,
    onChoose: () => undefined,
  });
  return screen.container;
}

async function renderAtRowEnd({
  platform = "android",
  chosen = "all",
}: {
  readonly platform?: Platform;
  readonly chosen?: Option;
} = {}): Promise<HTMLElement> {
  followCorePlatform(platform);
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  const row = document.createElement("div");
  row.style.display = "flex";
  row.style.flexWrap = "wrap";
  const heading = document.createElement("h2");
  heading.id = "show-heading";
  heading.textContent = "Show";
  row.append(heading);
  document.body.append(row);
  await render(SegmentedControl<Option>, {
    target: row,
    props: {
      options: OPTIONS,
      labels: LABELS,
      chosen,
      labelledBy: "show-heading",
      size: "small",
      isAtRowEnd: true,
      class: "max-inline-full",
      onChoose: () => undefined,
    },
  });
  return row;
}

function asElement(node: Node): HTMLElement {
  if (!(node instanceof HTMLElement)) {
    throw new Error("the segmented control drew no element");
  }
  return node;
}

function segment(name: string): HTMLElement {
  return asElement(page.getByRole("radio", { name }).element());
}

function track(): HTMLElement {
  return asElement(page.getByRole("radiogroup", { name: "Show" }).element());
}

function ownWidth(name: string): number {
  const alone = asElement(segment(name).cloneNode(true));
  alone.style.position = "absolute";
  track().append(alone);
  const width = alone.getBoundingClientRect().width;
  alone.remove();
  return width;
}

function roomFor(widths: readonly number[]): number {
  const style = getComputedStyle(track());
  return (
    widths.reduce((sum, width) => sum + width, 0) +
    (widths.length - 1) * Number.parseFloat(style.columnGap) +
    Number.parseFloat(style.paddingInlineStart) +
    Number.parseFloat(style.paddingInlineEnd) +
    SPARE
  );
}

function rows(): string[][] {
  const tops = [...new Set(NAMES.map((name) => segment(name).offsetTop))];
  return tops.map((top) =>
    NAMES.filter((name) => segment(name).offsetTop === top),
  );
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

test("wraps Android's segments into two columns, the last across both, once three of the widest no longer fit though their own widths would", async () => {
  const container = await renderShowChoice();
  const room = roomFor(NAMES.map(ownWidth));

  container.style.inlineSize = `${String(room)}px`;

  await expect.poll(rows).toEqual([["All", "Unread"], ["Bookmarked"]]);
});

test("keeps Android's segments on one row at their own widths while three of the widest fit", async () => {
  const container = await renderShowChoice();
  const widths = NAMES.map(ownWidth);
  const widest = Math.max(...widths);
  container.style.inlineSize = `${String(roomFor(widths))}px`;
  await expect.poll(rows).toEqual([["All", "Unread"], ["Bookmarked"]]);

  container.style.inlineSize = `${String(roomFor(NAMES.map(() => widest)))}px`;

  await expect.poll(rows).toEqual([NAMES]);
  expect(segment("All").getBoundingClientRect().width).toBeLessThan(
    segment("Bookmarked").getBoundingClientRect().width,
  );
});

test("tightens Linux's segments before wrapping them", async () => {
  const row = await renderAtRowEnd({ platform: "linux" });
  row.style.flexDirection = "column";
  const roomy = NAMES.map(ownWidth);
  row.style.inlineSize = `${String(roomFor(roomy))}px`;
  await expect.poll(rows).toEqual([NAMES]);
  expect(getComputedStyle(segment("All")).paddingInlineStart).toBe("14px");

  row.style.inlineSize = `${String(roomFor(roomy) - ROOM_GIVEN_UP)}px`;

  await expect
    .poll(() => getComputedStyle(segment("All")).paddingInlineStart)
    .toBe("4px");
  expect(rows()).toEqual([NAMES]);
});

test("rounds Android's wrapped segments to half their height, so a press can tighten them smoothly", async () => {
  const container = await renderShowChoice();
  container.style.inlineSize = `${String(roomFor(NAMES.map(ownWidth)))}px`;
  await expect.poll(rows).toEqual([["All", "Unread"], ["Bookmarked"]]);

  const all = segment("All");
  for (const animation of all.getAnimations()) {
    animation.finish();
  }

  expect(getComputedStyle(all).borderTopLeftRadius).toBe(
    `${String(all.getBoundingClientRect().height / 2)}px`,
  );
});

test("puts a group at its row's end back on one row once the row has room again", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);
  row.style.inlineSize = `${String(Math.max(...widths))}px`;
  await expect.poll(() => rows().length).toBe(NAMES.length);

  row.style.inlineSize = `${String(roomFor(widths))}px`;

  await expect.poll(rows).toEqual([NAMES]);
});

test("gives a group at its row's end a line of its own across the row once it no longer fits on one row", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);

  row.style.inlineSize = `${String(roomFor(widths) - SPARE * 2)}px`;

  await expect.poll(() => rows().length).toBeGreaterThan(1);
  expect(track().getBoundingClientRect().width).toBeCloseTo(
    row.getBoundingClientRect().width,
    0,
  );
  expect(track().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    asElement(row.firstElementChild ?? row).getBoundingClientRect().bottom,
  );
});

test("keeps a group at its row's end on one row when the row has not a pixel to spare", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);
  row.style.inlineSize = `${String(Math.max(...widths))}px`;
  await expect.poll(() => rows().length).toBe(NAMES.length);

  row.style.inlineSize = `${String(roomFor(widths) - SPARE)}px`;

  await expect.poll(rows).toEqual([NAMES]);
});

test("gives a group at its row's end a line of its own when the row is a quarter pixel short", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);

  row.style.inlineSize = `${String(roomFor(widths) - SPARE - SUBPIXEL_SHORTFALL)}px`;

  await expect.poll(() => rows().length).toBeGreaterThan(1);
  expect(track().getBoundingClientRect().width).toBeCloseTo(
    row.getBoundingClientRect().width,
    0,
  );
});

test("gives a group at its row's end the whole line once it wraps under its name, though it still fits one row", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);

  row.style.inlineSize = `${String(roomFor(widths) + ROOM_BESIDE_NAME)}px`;

  await expect
    .poll(() => track().getBoundingClientRect().width)
    .toBeCloseTo(row.getBoundingClientRect().width, 0);
  expect(rows()).toEqual([NAMES]);
  expect(track().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    asElement(row.firstElementChild ?? row).getBoundingClientRect().bottom,
  );
});

test("hands the whole line back once a wrapped group at its row's end fits beside its name again", async () => {
  const row = await renderAtRowEnd();
  const widths = NAMES.map(ownWidth);
  row.style.inlineSize = `${String(roomFor(widths) + ROOM_BESIDE_NAME)}px`;
  await expect
    .poll(() => track().getBoundingClientRect().width)
    .toBeCloseTo(row.getBoundingClientRect().width, 0);

  row.style.inlineSize = `${String(roomFor(widths) * 2)}px`;

  await expect
    .poll(() => track().getBoundingClientRect().width)
    .toBeCloseTo(roomFor(widths) - SPARE, 0);
  expect(track().getBoundingClientRect().top).toBeLessThan(
    asElement(row.firstElementChild ?? row).getBoundingClientRect().bottom,
  );
});

test("tightens segments that may give up padding before it wraps them, and loosens them once wrapped", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_TABLET.width, ANDROID_TABLET.height);
  const heading = document.createElement("h2");
  heading.id = "show-heading";
  heading.textContent = "Show";
  document.body.append(heading);
  const { container } = await render(SegmentedControl<Option>, {
    options: OPTIONS,
    labels: LABELS,
    chosen: "all",
    labelledBy: "show-heading",
    isFullWidth: true,
    segmentClass: "px-md",
    tightSegmentClass: "px-sm",
    onChoose: () => undefined,
  });
  const paddings = () =>
    NAMES.map((name) => getComputedStyle(segment(name)).paddingInlineStart);
  const roomy = roomFor(NAMES.map(ownWidth));
  const given = NAMES.length * 2 * (ROOMY_PADDING - TIGHT_PADDING);
  expect(paddings()).toEqual(NAMES.map(() => `${String(ROOMY_PADDING)}px`));

  container.style.inlineSize = `${String(roomy - given / 2)}px`;
  await expect
    .poll(paddings)
    .toEqual(NAMES.map(() => `${String(TIGHT_PADDING)}px`));
  expect(rows()).toEqual([NAMES]);

  container.style.inlineSize = `${String(roomy - given - SPARE * 2)}px`;
  await expect.poll(() => rows().length).toBeGreaterThan(1);
  expect(paddings()).toEqual(NAMES.map(() => `${String(ROOMY_PADDING)}px`));
});

function cornersOf(name: string): readonly string[] {
  const style = getComputedStyle(segment(name));
  return [
    style.borderStartStartRadius,
    style.borderStartEndRadius,
    style.borderEndEndRadius,
    style.borderEndStartRadius,
  ];
}

test("keeps the outer corners of Android's first and last segments round once wrapped, and the chosen one a pill", async () => {
  const row = await renderAtRowEnd();
  row.style.inlineSize = `${String(Math.max(...NAMES.map(ownWidth)))}px`;
  await expect.poll(() => rows().length).toBe(NAMES.length);

  await expect
    .poll(() => cornersOf("Bookmarked"))
    .toEqual(["8px", "20px", "20px", "8px"]);
  expect(cornersOf("Unread")).toEqual(["8px", "8px", "8px", "8px"]);
  const pill = `${String(segment("All").getBoundingClientRect().height / 2)}px`;
  await expect.poll(() => cornersOf("All")).toEqual([pill, pill, pill, pill]);
});

test("rounds only the top start corner of Android's first segment once wrapped and not chosen", async () => {
  const row = await renderAtRowEnd({ chosen: "unread" });
  row.style.inlineSize = `${String(Math.max(...NAMES.map(ownWidth)))}px`;
  await expect.poll(() => rows().length).toBe(NAMES.length);

  await expect
    .poll(() => cornersOf("All"))
    .toEqual(["20px", "8px", "8px", "8px"]);
});

test("moves Android's label-hugging segments off one row once their drawn labels no longer fit it", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE.width, ANDROID_PHONE.height);
  const heading = document.createElement("h2");
  heading.id = "show-heading";
  heading.textContent = "Show";
  document.body.append(heading);
  const screen = await render(SegmentedControl<Option>, {
    options: OPTIONS,
    labels: LABELS,
    chosen: "all",
    labelledBy: "show-heading",
    hugsLabels: true,
    class: "max-inline-full",
    onChoose: () => undefined,
  });
  const widths = NAMES.map(ownWidth);

  screen.container.style.inlineSize = `${String(roomFor(widths) - SPARE * 2)}px`;

  await expect.poll(() => rows().length).toBeGreaterThan(1);
});

test("measures Android's segments with their letter spacing on a wide window", async () => {
  document.documentElement.style.setProperty(
    "--text-scale",
    LARGEST_TEXT_SCALE,
  );
  await renderShowChoice(ANDROID_WIDE);
  const measured = [
    ...asElement(track().querySelector(":scope > span") ?? track()).children,
  ];

  expect(measured.map((copy) => copy.getBoundingClientRect().width)).toEqual(
    NAMES.map(ownWidth),
  );
});
