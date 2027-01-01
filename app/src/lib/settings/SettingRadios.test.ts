import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import SettingRadios from "./SettingRadios.svelte";

interface RadioLook {
  readonly platform: Platform;
  readonly size: number;
  readonly dot: number;
  readonly edgeWidth: string;
  readonly edgeOff: string;
  readonly edgeOn: string;
}

const LOOKS: readonly RadioLook[] = [
  {
    platform: "linux",
    size: 16,
    dot: 6,
    edgeWidth: "1px",
    edgeOff: "--input-border",
    edgeOn: "--primary",
  },
  {
    platform: "android",
    size: 20,
    dot: 10,
    edgeWidth: "2px",
    edgeOff: "--color-muted",
    edgeOn: "--primary",
  },
  {
    platform: "windows",
    size: 16,
    dot: 8,
    edgeWidth: "1px",
    edgeOff: "--input",
    edgeOn: "--input",
  },
];

function ringOf(name: string): HTMLElement {
  const ring = page
    .getByRole("radio", { name })
    .element()
    .querySelector<HTMLElement>(":scope > span[aria-hidden]");
  if (ring === null) {
    throw new Error(`the ${name} radio has no ring`);
  }
  return ring;
}

function dotOf(ring: HTMLElement): Element {
  if (ring.firstElementChild === null) {
    throw new Error("the chosen radio has no dot");
  }
  return ring.firstElementChild;
}

function resolvedShadow(token: string): string {
  const probe = document.createElement("span");
  probe.style.boxShadow = `var(${token})`;
  document.body.append(probe);
  const shadow = getComputedStyle(probe).boxShadow;
  probe.remove();
  return shadow;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const look of LOOKS) {
  test(`draws the ${look.platform} radio at its own size and edge`, async () => {
    await page.viewport(look.platform === "android" ? 400 : 1280, 800);
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    await render(SettingRadios, {
      title: "Time format",
      options: ["clock", "words"],
      labels: { clock: "Clock", words: "Words" },
      chosen: "clock",
      onChoose: () => undefined,
    });

    const chosen = ringOf("Clock");
    const other = ringOf("Words");
    const dot = chosen.firstElementChild;

    expect(chosen.getBoundingClientRect().width).toBeCloseTo(look.size, 0);
    expect(dot?.getBoundingClientRect().width).toBeCloseTo(look.dot, 0);
    expect(getComputedStyle(chosen).borderTopWidth).toBe(look.edgeWidth);
    expect(getComputedStyle(chosen).borderTopColor).toBe(
      resolvedColour(look.edgeOn, "color"),
    );
    expect(getComputedStyle(other).borderTopColor).toBe(
      resolvedColour(look.edgeOff, "color"),
    );
  });
}

test("fills linux's chosen radio with the accent around a light dot", async () => {
  document.documentElement.dataset.platform = "linux";
  document.documentElement.dataset.theme = "light";
  await render(SettingRadios, {
    title: "Time format",
    options: ["clock", "words"],
    labels: { clock: "Clock", words: "Words" },
    chosen: "clock",
    onChoose: () => undefined,
  });
  const chosen = ringOf("Clock");
  const dot = chosen.firstElementChild;

  expect(getComputedStyle(chosen).backgroundColor).toBe(
    resolvedColour("--primary", "backgroundColor"),
  );
  expect(dot && getComputedStyle(dot).backgroundColor).toBe(
    resolvedColour("--primary-foreground", "backgroundColor"),
  );
  expect(getComputedStyle(ringOf("Words")).backgroundColor).toBe(
    resolvedColour("--control-off", "backgroundColor"),
  );
});

test("ticks the chosen row on iOS, with no ring, under a heading that names the list", async () => {
  followCorePlatform("ios");
  await render(SettingRadios, {
    title: "Time format",
    options: ["clock", "words"],
    labels: { clock: "Clock", words: "Words" },
    hints: { words: "As people say it" },
    chosen: "clock",
    onChoose: () => undefined,
  });
  const chosen = page.getByRole("radio", { name: "Clock", exact: true });
  const other = page.getByRole("radio", { name: "Words", exact: true });

  await expect
    .element(page.getByRole("radiogroup", { name: "Time format" }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole("heading", { name: "Time format" }))
    .toBeInTheDocument();
  await expect.element(chosen).toBeChecked();
  await expect.element(other).toHaveAccessibleDescription("As people say it");
  expect(chosen.element().querySelectorAll("svg")).toHaveLength(1);
  expect(other.element().querySelectorAll("svg")).toHaveLength(0);
  expect(chosen.element().querySelector("[data-radio-mark]")).toBeNull();
});

test("draws the macos radio as a 16px field with a rim and a 4.8px dot in the accent", async () => {
  document.documentElement.dataset.platform = "macos";
  document.documentElement.dataset.theme = "light";
  await render(SettingRadios, {
    title: "Time format",
    options: ["clock", "words"],
    labels: { clock: "Clock", words: "Words" },
    chosen: "clock",
    onChoose: () => undefined,
  });

  const chosen = ringOf("Clock");
  const other = ringOf("Words");

  expect(chosen.getBoundingClientRect().width).toBeCloseTo(16, 0);
  expect(chosen.firstElementChild?.getBoundingClientRect().width).toBeCloseTo(
    4.8,
    1,
  );
  expect(getComputedStyle(chosen).borderTopWidth).toBe("0px");
  expect(getComputedStyle(chosen).backgroundColor).toBe(
    resolvedColour("--color-accent", "color"),
  );
  expect(getComputedStyle(dotOf(chosen)).backgroundColor).toBe(
    resolvedColour("--color-on-accent", "color"),
  );
  expect(getComputedStyle(other).borderTopWidth).toBe("0px");
  expect(getComputedStyle(other).backgroundColor).toBe(
    resolvedColour("--native-color-radio-field", "color"),
  );
  expect(getComputedStyle(other).boxShadow).toContain(
    resolvedShadow("--native-shadow-radio-rim"),
  );
});

const ANDROID_PHONE_WIDTH = 400;
const HEADING_SIZE = "14px";
const HEADING_WEIGHT = "500";

for (const theme of ["light", "dark"] as const) {
  test(`heads the android phone group at 14px medium in the accent in the ${theme} theme`, async () => {
    followCorePlatform("android");
    document.documentElement.dataset.theme = theme;
    await page.viewport(ANDROID_PHONE_WIDTH, 800);
    await render(SettingRadios, {
      title: "Time format",
      options: ["clock", "words"],
      labels: { clock: "Clock", words: "Words" },
      chosen: "clock",
      onChoose: () => undefined,
    });

    const style = getComputedStyle(
      page.getByRole("heading", { name: "Time format" }).element(),
    );

    expect(style.fontSize).toBe(HEADING_SIZE);
    expect(style.fontWeight).toBe(HEADING_WEIGHT);
    expect(style.color).toBe(resolvedColour("--color-accent", "color"));
  });
}

test("marks itself as a settings group", async () => {
  followCorePlatform("android");
  await page.viewport(ANDROID_PHONE_WIDTH, 800);
  await render(SettingRadios, {
    title: "Time format",
    options: ["clock", "words"],
    labels: { clock: "Clock", words: "Words" },
    chosen: "clock",
    onChoose: () => undefined,
  });

  const group = page.getByRole("radiogroup").element().closest("section");

  expect(group).toHaveAttribute("data-settings-group");
});

for (const theme of ["light", "dark"] as const) {
  test(`keeps an Android tablet's unchosen radio in the outline in the ${theme} theme`, async () => {
    followCorePlatform("android");
    document.documentElement.dataset.theme = theme;
    await page.viewport(820, 1180);
    await render(SettingRadios, {
      title: "Time format",
      options: ["clock", "words"],
      labels: { clock: "Clock", words: "Words" },
      chosen: "clock",
      onChoose: () => undefined,
    });

    expect(getComputedStyle(ringOf("Words")).borderTopColor).toBe(
      resolvedColour("--android-outline", "color"),
    );
  });

  test(`rings an Android phone's unchosen radio in the muted ink in the ${theme} theme`, async () => {
    followCorePlatform("android");
    document.documentElement.dataset.theme = theme;
    await page.viewport(ANDROID_PHONE_WIDTH, 800);
    await render(SettingRadios, {
      title: "Time format",
      options: ["clock", "words"],
      labels: { clock: "Clock", words: "Words" },
      chosen: "clock",
      onChoose: () => undefined,
    });

    expect(getComputedStyle(ringOf("Words")).borderTopColor).toBe(
      resolvedColour("--color-muted", "color"),
    );
  });
}

test("draws linux's lines between radio rows straight to their ends", async () => {
  document.documentElement.dataset.platform = "linux";
  document.documentElement.dataset.theme = "light";
  await render(SettingRadios, {
    title: "Time format",
    options: ["clock", "words"],
    labels: { clock: "Clock", words: "Words" },
    chosen: "clock",
    onChoose: () => undefined,
  });
  const row = getComputedStyle(
    page.getByRole("radio", { name: "Clock" }).element(),
  );

  expect([row.borderBottomLeftRadius, row.borderBottomWidth]).toEqual([
    "0px",
    "1px",
  ]);
});
