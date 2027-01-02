import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import LibrarySelectionHeader from "./LibrarySelectionHeader.svelte";

const IOS_TOUCH_TARGET = 44;
const PHONE = { width: 402, height: 874 };
const CLEAR_LAYER = "rgba(0, 0, 0, 0) 0px 0px 0px 0px";
const TABLET = { width: 820, height: 1180 };

function renderHeader(platform: Platform) {
  const onSelectAll = vi.fn();
  const onCancel = vi.fn();
  followCorePlatform(platform);
  const view = render(LibrarySelectionHeader, {
    platform,
    count: 3,
    onSelectAll,
    onCancel,
  });
  return { view, onSelectAll, onCancel };
}

beforeEach(async () => {
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.still;
  document.documentElement.style.removeProperty("--text-scale");
  delete document.documentElement.dataset.systemMotion;
  document.body.replaceChildren();
});

test("puts Select all on the left and Done on the right of the count on an iPhone", async () => {
  const { onSelectAll, onCancel } = renderHeader("ios");

  const selectAll = page.getByRole("button", { name: "Select all" });
  const done = page.getByRole("button", { name: "Done" });
  const count = page.getByText("3 selected");
  const left = selectAll.element().getBoundingClientRect();
  const middle = count.element().getBoundingClientRect();
  const right = done.element().getBoundingClientRect();

  expect(left.right).toBeLessThanOrEqual(middle.left);
  expect(middle.right).toBeLessThanOrEqual(right.left);
  await expect
    .element(page.getByRole("button", { name: "Cancel selecting" }))
    .not.toBeInTheDocument();

  expect(getComputedStyle(done.element()).backgroundColor).not.toBe(
    getComputedStyle(selectAll.element()).backgroundColor,
  );
  expect(right.height).toBe(left.height);
  expect(left.height).toBe(IOS_TOUCH_TARGET);
  expect(left.width).toBeGreaterThanOrEqual(IOS_TOUCH_TARGET);
  expect(right.width).toBeGreaterThanOrEqual(IOS_TOUCH_TARGET);
  expect(right.top).toBe(left.top);
  expect(middle.top + middle.height / 2).toBeCloseTo(
    left.top + left.height / 2,
    1,
  );

  await selectAll.click();
  await done.click();
  expect({
    selectAll: onSelectAll.mock.calls.length,
    done: onCancel.mock.calls.length,
  }).toEqual({ selectAll: 1, done: 1 });
});

test("draws Select all as a glass bar button at weight 510 on an iPhone", () => {
  renderHeader("ios");
  const button = page.getByRole("button", { name: "Select all" }).element();
  const style = getComputedStyle(button);

  expect({
    isCapsule:
      Number.parseFloat(style.borderTopLeftRadius) >=
      button.getBoundingClientRect().height / 2,
    weight: style.fontWeight,
    fill: style.backgroundColor,
  }).toEqual({
    isCapsule: true,
    weight: "510",
    fill: resolvedColour("--color-native-bar-button", "backgroundColor"),
  });
});

test("draws Done as a bar-sized capsule on the primary fill, without the glass shadow, on an iPhone", () => {
  renderHeader("ios");
  const style = getComputedStyle(
    page.getByRole("button", { name: "Done" }).element(),
  );

  expect({
    fill: style.backgroundColor,
    ink: style.color,
    weight: style.fontWeight,
    hasShadow:
      style.boxShadow.replaceAll(CLEAR_LAYER, "").replaceAll(",", "").trim() !==
      "",
  }).toEqual({
    fill: resolvedColour("--color-native-button-primary", "backgroundColor"),
    ink: resolvedColour("--color-native-on-button-primary", "color"),
    weight: "510",
    hasShadow: false,
  });
});

test("centres the count between the buttons on an iPhone", () => {
  renderHeader("ios");

  expect(
    getComputedStyle(page.getByText("3 selected").element()).textAlign,
  ).toBe("center");
});

test("gives the count a line of its own on the narrowest iPhone at the largest text, and takes it back with room", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  await page.viewport(320, 568);
  renderHeader("ios");
  const count = page.getByText("3 selected").element();
  const done = page.getByRole("button", { name: "Done" }).element();
  const buttonBottom = (): number => done.getBoundingClientRect().bottom;

  await expect
    .poll(() => count.getBoundingClientRect().top)
    .toBeGreaterThanOrEqual(buttonBottom());
  expect(count.getBoundingClientRect().height).toBeLessThan(
    2 * Number.parseFloat(getComputedStyle(count).lineHeight),
  );

  await page.viewport(560, 568);

  await expect
    .poll(() => count.getBoundingClientRect().top)
    .toBeLessThan(buttonBottom());
});

test("keeps the cancel button and no Done on an Android phone", async () => {
  renderHeader("android");

  expect(
    getComputedStyle(page.getByRole("button", { name: "Select all" }).element())
      .backgroundColor,
  ).toBe("rgba(0, 0, 0, 0)");
  await expect
    .element(page.getByRole("button", { name: "Cancel selecting" }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Done" }))
    .not.toBeInTheDocument();
});

test("draws the close button as a 24px Material icon on the tonal contextual bar on an Android phone", () => {
  renderHeader("android");
  const close = page
    .getByRole("button", { name: "Cancel selecting" })
    .element();
  const bar = page.getByText("3 selected").element().parentElement;

  expect(
    close.querySelector("[data-icon='x']")?.getBoundingClientRect().width,
  ).toBe(24);
  expect(close.querySelector("svg")).toBeNull();
  expect(getComputedStyle(bar ?? close).backgroundColor).toBe(
    resolvedColour("--color-native-top-bar-scrolled", "backgroundColor"),
  );
});

test("keeps the Lucide close icon on a Linux window", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  renderHeader("linux");
  const close = page
    .getByRole("button", { name: "Cancel selecting" })
    .element();

  expect(close.querySelector("svg")).not.toBeNull();
});

test("puts Select all and Done on one row with the count under them on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const { onSelectAll, onCancel } = renderHeader("ios");

  const selectAll = page.getByRole("button", { name: "Select all" });
  const done = page.getByRole("button", { name: "Done" });
  const left = selectAll.element().getBoundingClientRect();
  const right = done.element().getBoundingClientRect();
  const count = page.getByText("3 selected").element().getBoundingClientRect();

  expect(right.left).toBeGreaterThan(left.right);
  expect(right.top).toBeCloseTo(left.top, 0);
  expect(count.top).toBeGreaterThanOrEqual(left.bottom);
  expect(count.left).toBeCloseTo(left.left, 0);
  await expect
    .element(page.getByRole("button", { name: "Cancel selecting" }))
    .not.toBeInTheDocument();

  await selectAll.click();
  await done.click();
  expect({
    selectAll: onSelectAll.mock.calls.length,
    done: onCancel.mock.calls.length,
  }).toEqual({ selectAll: 1, done: 1 });
});

test("sets the count at title large on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  renderHeader("ios");
  const text = page.getByText("3 selected").element();
  const title = getComputedStyle(text.parentElement as HTMLElement);
  const label = getComputedStyle(text);

  expect({
    size: title.fontSize,
    line: title.lineHeight,
    weight: title.fontWeight,
    align: title.textAlign,
    above: title.paddingTop,
    below: title.paddingBottom,
    overflow: label.overflow,
    ellipsis: label.textOverflow,
  }).toEqual({
    size: "34px",
    line: "41px",
    weight: "700",
    align: "start",
    above: "10px",
    below: "8px",
    overflow: "hidden",
    ellipsis: "ellipsis",
  });
});

test("draws Select all as a glass bar button and Done on the primary fill on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  renderHeader("ios");
  const selectAll = getComputedStyle(
    page.getByRole("button", { name: "Select all" }).element(),
  );
  const done = getComputedStyle(
    page.getByRole("button", { name: "Done" }).element(),
  );

  expect({
    selectAllFill: selectAll.backgroundColor,
    doneFill: done.backgroundColor,
    doneInk: done.color,
  }).toEqual({
    selectAllFill: resolvedColour(
      "--color-native-bar-button",
      "backgroundColor",
    ),
    doneFill: resolvedColour(
      "--color-native-button-primary",
      "backgroundColor",
    ),
    doneInk: resolvedColour("--color-native-on-button-primary", "color"),
  });
});

test("draws Done on the dark primary fill on an iPad in the dark theme", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  document.documentElement.dataset.theme = "dark";
  renderHeader("ios");
  const done = getComputedStyle(
    page.getByRole("button", { name: "Done" }).element(),
  );

  expect({ fill: done.backgroundColor, ink: done.color }).toEqual({
    fill: resolvedColour("--color-native-button-primary", "backgroundColor"),
    ink: resolvedColour("--color-native-on-button-primary", "color"),
  });
  expect(done.backgroundColor).toBe("rgb(127, 203, 157)");
});

test("keeps the cancel button and no Done on an Android tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  renderHeader("android");

  await expect
    .element(page.getByRole("button", { name: "Cancel selecting" }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Done" }))
    .not.toBeInTheDocument();
});

const DESKTOP = { width: 1280, height: 800 };

for (const { platform, screen, where } of [
  { platform: "android", screen: PHONE, where: "an Android phone" },
  { platform: "android", screen: TABLET, where: "an Android tablet" },
] as const) {
  test(`offers Invert the selection on ${where}`, async () => {
    await page.viewport(screen.width, screen.height);
    followCorePlatform(platform);

    await render(LibrarySelectionHeader, {
      platform,
      count: 3,
      onSelectAll: vi.fn(),
      onInvert: vi.fn(),
      onCancel: vi.fn(),
    });

    await expect
      .element(page.getByRole("button", { name: "Invert the selection" }))
      .toBeInTheDocument();
  });
}

for (const { platform, screen, where } of [
  { platform: "ios", screen: PHONE, where: "an iPhone" },
  { platform: "linux", screen: DESKTOP, where: "a Linux desktop" },
] as const) {
  test(`offers no Invert the selection on ${where}`, async () => {
    await page.viewport(screen.width, screen.height);
    followCorePlatform(platform);

    await render(LibrarySelectionHeader, {
      platform,
      count: 3,
      onSelectAll: vi.fn(),
      onInvert: vi.fn(),
      onCancel: vi.fn(),
    });

    await expect.element(page.getByText("3 selected")).toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Invert the selection" }))
      .not.toBeInTheDocument();
  });
}

test("reveals the selection header only when Navigation and system motion allow it", () => {
  renderHeader("ios");
  const toolbar = page
    .getByRole("button", { name: "Done" })
    .element()
    .closest("[data-page-toolbar]");
  if (toolbar === null) {
    throw new Error("Missing selection toolbar");
  }
  const root = document.documentElement;

  expect(getComputedStyle(toolbar).animationName).toBe(
    "library-selection-reveal",
  );
  root.dataset.still = "navigation";
  expect(getComputedStyle(toolbar).animationName).toBe("none");
  delete root.dataset.still;
  root.dataset.systemMotion = "removed";
  expect(getComputedStyle(toolbar).animationName).toBe("none");
});
