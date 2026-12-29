import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { showReadingSettingsTab } from "../../../tests/components/reading-settings-tab";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";

const SheetWithAppContext = WithAppContext<{
  platform: Platform;
  canUseMyPace?: boolean;
}>;

const PHONE = { width: 400, height: 800 };
const TABLET = { width: 900, height: 800 };

async function openSheet(
  platform: Platform,
  size = PHONE,
  canUseMyPace = true,
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(size.width, size.height);
  await render(SheetWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { platform, canUseMyPace },
  });
}

function asElement(element: Element): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the settings drew no element");
  }
  return element;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each([
  ["android", TABLET],
  ["ios", TABLET],
  ["linux", PHONE],
] as const)(
  "keeps the toggle group on %s at this width",
  async (platform, size) => {
    await openSheet(platform, size);

    for (const name of ["Apply to", "Page layout", "Background", "Controls"]) {
      if (name === "Controls") {
        await showReadingSettingsTab("Controls");
      }
      await expect
        .element(page.getByRole("group", { name, exact: true }))
        .toHaveAttribute("data-slot", "toggle-group");
    }
    expect(page.getByRole("radiogroup").elements()).toHaveLength(0);
  },
);

async function chooseMode(name: string): Promise<void> {
  await page.getByRole("combobox", { name: "Reading mode" }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

function accentColour(): string {
  const probe = document.createElement("span");
  probe.className = "text-accent";
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

function heading(name: string): HTMLElement {
  return asElement(page.getByRole("heading", { name, level: 3 }).element());
}

function settingRowEdges(): string[] {
  return Array.from(document.querySelectorAll('[data-slot="setting-row"]')).map(
    (row) => {
      const style = getComputedStyle(row);
      return `${style.borderTopWidth} ${style.borderBottomWidth}`;
    },
  );
}

test("sets Android's section headings at 16 over 24 in medium weight and the accent", async () => {
  await openSheet("android");
  const style = getComputedStyle(heading("Smart features"));

  expect(style.fontSize).toBe("16px");
  expect(style.lineHeight).toBe("24px");
  expect(style.fontWeight).toBe("500");
  expect(style.color).toBe(accentColour());
});

test.each([
  ["android", TABLET],
  ["ios", TABLET],
  ["linux", PHONE],
] as const)(
  "keeps %s's semibold headings and divided rows at this width",
  async (platform, size) => {
    await openSheet(platform, size);
    await showReadingSettingsTab("Controls");

    expect(getComputedStyle(heading("Pages")).fontWeight).toBe("600");
    expect(new Set(settingRowEdges()).size).toBeGreaterThan(1);
  },
);

function lineUnder(row: Element | null | undefined): string {
  const style = row == null ? undefined : getComputedStyle(row);
  return `${style?.borderBottomWidth ?? "no row"} ${style?.borderBottomStyle ?? ""}`;
}

async function choose(field: string, option: string): Promise<void> {
  await page.getByRole("combobox", { name: field, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("draws the line above Page turn under an Android tablet's tap zone preview", async () => {
  await openSheet("android", TABLET);

  await choose("Tap zones", "Left hand");
  const preview = page.getByRole("list", { name: "Tap zone preview" });
  expect(lineUnder(preview.element().parentElement)).toBe("1px solid");
});

test("draws a line under each part of an Android tablet's Auto scroll speed", async () => {
  await openSheet("android", TABLET);

  await choose("Reading mode", "Long strip");
  await page.getByRole("radio", { name: "Set speed" }).click();
  const savedFor = page.getByRole("group", { name: "Save the speed for" });
  expect(
    lineUnder(savedFor.element().closest('[data-slot="setting-row"]')),
  ).toBe("1px solid");
  const slider = page.getByRole("slider", { name: /per minute|a minute/ });
  expect(
    lineUnder(
      slider.element().closest("[data-dependent-settings]")?.firstElementChild,
    ),
  ).toBe("1px solid");
  expect(
    lineUnder(page.getByRole("button", { name: /^Use the default/ }).element()),
  ).toBe("1px solid");
});

test("changes the reading mode from the menu of Android's row", async () => {
  await openSheet("android");

  await chooseMode("Right to left");

  await expect
    .element(page.getByRole("combobox", { name: "Reading mode" }))
    .toHaveTextContent("Right to left");
});

test.each([
  ["android", TABLET],
  ["ios", TABLET],
  ["linux", PHONE],
] as const)(
  "keeps %s's reading mode beside its label in the shared select",
  async (platform, size) => {
    await openSheet(platform, size);

    expect(document.querySelector('[data-slot="outlined-select"]')).toBeNull();
  },
);

test("keeps the long strip's Reading mode in the same row on an Android phone", async () => {
  await openSheet("android");

  await chooseMode("Long strip");

  await expect
    .element(page.getByRole("combobox", { name: "Reading mode" }))
    .toHaveTextContent("Long strip");
  expect(
    page.getByRole("button", { name: /^Reading mode/ }).elements(),
  ).toHaveLength(0);
});

test("turns Android's Reading mode on a tablet into a choice dialog row once the long strip is picked from the menu", async () => {
  await openSheet("android", TABLET);

  await page.getByRole("combobox", { name: "Reading mode" }).click();
  await page
    .getByRole("listbox", { name: "Reading mode" })
    .getByRole("option", { name: "Long strip" })
    .click();

  const row = page.getByRole("button", { name: /^Reading mode/ });
  await expect.element(row).toHaveAttribute("aria-haspopup", "dialog");
  expect(row.element().textContent).toContain("Long strip");
  expect(
    page.getByRole("combobox", { name: "Reading mode" }).elements(),
  ).toHaveLength(0);
});

test.each([
  ["ios", TABLET],
  ["linux", PHONE],
] as const)(
  "keeps %s's long strip reading mode beside its label in the shared select",
  async (platform, size) => {
    await openSheet(platform, size);
    await page
      .getByRole("combobox", { name: "Reading mode" })
      .selectOptions("longStrip");

    await expect
      .element(page.getByRole("combobox", { name: "Reading mode" }))
      .toHaveValue("longStrip");
    expect(
      page.getByRole("button", { name: /^Reading mode/ }).elements(),
    ).toHaveLength(0);
  },
);
