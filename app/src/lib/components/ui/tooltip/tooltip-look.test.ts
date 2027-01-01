import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import TooltipHarness from "./TooltipHarness.svelte";

const PHONE = { width: 390, height: 844 };
const ANDROID_WIDER_SCREENS = [
  { screen: "tablet", width: 820, height: 1180 },
  { screen: "desktop", width: 1280, height: 800 },
] as const;

interface TooltipLook {
  readonly platform: Platform;
  readonly padding: string;
  readonly hasArrow: boolean;
  readonly edge: string;
  readonly keyFill: string;
}

const LOOKS: readonly TooltipLook[] = [
  {
    platform: "linux",
    padding: "6px 12px",
    hasArrow: true,
    edge: "0px",
    keyFill: "color-mix(in oklch, var(--background) 20%, transparent)",
  },
  {
    platform: "android",
    padding: "4px 8px",
    hasArrow: false,
    edge: "0px",
    keyFill: "color-mix(in oklch, var(--background) 20%, transparent)",
  },
  {
    platform: "ios",
    padding: "6px 12px",
    hasArrow: true,
    edge: "0px",
    keyFill: "color-mix(in oklch, var(--background) 20%, transparent)",
  },
  {
    platform: "macos",
    padding: "3px 7px",
    hasArrow: false,
    edge: "1px",
    keyFill: "var(--muted)",
  },
  {
    platform: "windows",
    padding: "6px 9px 8px",
    hasArrow: false,
    edge: "1px",
    keyFill: "transparent",
  },
];

afterEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const look of LOOKS) {
  test(`draws the ${look.platform} tooltip with its own padding, edge, arrow and key chip`, async () => {
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    const screen = await render(TooltipHarness, {
      label: "Rescan",
      keys: ["Del"],
      onclick: () => undefined,
    });
    await userEvent.hover(
      screen.getByRole("button", { name: "Rescan Sample Comics" }),
    );
    const label = page.getByText("Rescan", { exact: true });
    await expect.element(label).toBeVisible();

    const card = label.element().closest<HTMLElement>("[data-tooltip-content]");
    const arrow = card?.querySelector("[data-arrow]");
    const chip = card?.querySelector("kbd");

    expect(card && getComputedStyle(card).padding).toBe(look.padding);
    expect(card && getComputedStyle(card).borderTopWidth).toBe(look.edge);
    expect(
      arrow instanceof Element && arrow.getBoundingClientRect().width > 0,
    ).toBe(look.hasArrow);
    expect(chip && getComputedStyle(chip).backgroundColor).toBe(
      resolvedColour(look.keyFill, "backgroundColor"),
    );
  });
}

test("rounds Linux's tooltip to 18px in medium type, its key without a ring", async () => {
  document.documentElement.dataset.platform = "linux";
  document.documentElement.dataset.theme = "light";
  const screen = await render(TooltipHarness, {
    label: "Rescan",
    keys: ["Del"],
    onclick: () => undefined,
  });
  await userEvent.hover(
    screen.getByRole("button", { name: "Rescan Sample Comics" }),
  );
  const label = page.getByText("Rescan", { exact: true });
  await expect.element(label).toBeVisible();
  const card = label.element().closest("[data-tooltip-content]");
  const chip = card?.querySelector("kbd");

  expect(card && getComputedStyle(card).borderTopLeftRadius).toBe("18px");
  expect(card && getComputedStyle(card).fontWeight).toBe("500");
  expect(chip && getComputedStyle(chip).boxShadow).not.toMatch(
    / 0px 0px 0px 1px/,
  );
});

const WINDOWS_TOOLTIPS = {
  light: {
    fill: "rgba(252, 252, 252, 0.85)",
    edge: "rgba(0, 0, 0, 0.06)",
    lift: "rgba(0, 0, 0, 0.14) 0px 4px 8px 0px",
    ink: "rgba(0, 0, 0, 0.894)",
  },
  dark: {
    fill: "rgba(44, 44, 44, 0.96)",
    edge: "rgba(0, 0, 0, 0.2)",
    lift: "rgba(0, 0, 0, 0.26) 0px 4px 8px 0px",
    ink: "rgb(255, 255, 255)",
  },
} as const;

for (const [theme, look] of Object.entries(WINDOWS_TOOLTIPS)) {
  test(`draws Windows's ToolTip in the ${theme} theme on the menu's acrylic with a 4 corner and its own lift`, async () => {
    document.documentElement.dataset.platform = "windows";
    document.documentElement.dataset.theme = theme;
    const screen = await render(TooltipHarness, {
      label: "Rescan",
      onclick: () => undefined,
    });
    await userEvent.hover(
      screen.getByRole("button", { name: "Rescan Sample Comics" }),
    );
    const label = page.getByText("Rescan", { exact: true });
    await expect.element(label).toBeVisible();

    const card = label.element().closest("[data-tooltip-content]");
    const style = card && getComputedStyle(card);

    expect(style?.backgroundColor).toBe(look.fill);
    expect(style?.borderTopColor).toBe(look.edge);
    expect(style?.borderTopLeftRadius).toBe("4px");
    expect(style?.boxShadow).toContain(look.lift);
    expect(style?.color).toBe(look.ink);
    expect(style?.backdropFilter).toBe("blur(30px)");
  });
}

test("sets a tooltip's label at the caption size in regular weight", async () => {
  const screen = await render(TooltipHarness, {
    label: "Rescan",
    onclick: () => undefined,
  });
  await userEvent.hover(
    screen.getByRole("button", { name: "Rescan Sample Comics" }),
  );
  const label = page.getByText("Rescan", { exact: true });
  await expect.element(label).toBeVisible();

  const card = label.element().closest("[data-tooltip-content]");
  const style = card && getComputedStyle(card);

  expect(style?.fontSize).toBe("12px");
  expect(style?.fontWeight).toBe("400");
});

for (const { screen, width, height } of ANDROID_WIDER_SCREENS) {
  test(`keeps the Android ${screen} tooltip as before, filled in the accent with an arrow`, async () => {
    await page.viewport(width, height);
    document.documentElement.dataset.platform = "android";
    document.documentElement.dataset.theme = "light";
    const screenOf = await render(TooltipHarness, {
      label: "Rescan",
      onclick: () => undefined,
    });
    await userEvent.hover(
      screenOf.getByRole("button", { name: "Rescan Sample Comics" }),
    );
    const label = page.getByText("Rescan", { exact: true });
    await expect.element(label).toBeVisible();

    const card = label.element().closest<HTMLElement>("[data-tooltip-content]");
    const arrow = card?.querySelector("[data-arrow]");
    const style = card && getComputedStyle(card);

    expect(style?.padding).toBe("6px 12px");
    expect(style?.backgroundColor).toBe(
      resolvedColour("var(--primary)", "backgroundColor"),
    );
    expect(
      arrow instanceof Element && arrow.getBoundingClientRect().width > 0,
    ).toBe(true);
  });
}

test.each([
  { screen: "phone", ...PHONE, ease: /^linear\(/ },
  ...ANDROID_WIDER_SCREENS.map(({ screen, width, height }) => ({
    screen,
    width,
    height,
    ease: /^cubic-bezier\(0\.32, 0\.72, 0, 1\)$/,
  })),
])(
  "fades an Android $screen tooltip in over 150 ms on its own curve",
  async ({ width, height, ease }) => {
    await page.viewport(width, height);
    document.documentElement.dataset.platform = "android";
    document.documentElement.dataset.theme = "light";
    const screen = await render(TooltipHarness, {
      label: "Rescan",
      onclick: () => undefined,
    });
    await userEvent.hover(
      screen.getByRole("button", { name: "Rescan Sample Comics" }),
    );
    const label = page.getByText("Rescan", { exact: true });
    await expect.element(label).toBeVisible();

    const card = label.element().closest("[data-tooltip-content]");
    const style = card && getComputedStyle(card);

    expect(style?.transitionDuration).toBe("0.15s");
    expect(style?.transitionTimingFunction).toMatch(ease);
  },
);
