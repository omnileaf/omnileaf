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
  ["macos", PHONE],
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

test.each([
  ["phone", PHONE],
  ["tablet", TABLET],
])(
  "sets Android's section headings at 16 over 24 in medium weight and the accent on a %s",
  async (_device, size) => {
    await openSheet("android", size);
    const style = getComputedStyle(heading("Smart features"));

    expect(style.fontSize).toBe("16px");
    expect(style.lineHeight).toBe("24px");
    expect(style.fontWeight).toBe("500");
    expect(style.color).toBe(accentColour());
  },
);

test.each([
  ["macos", PHONE],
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

test.each([
  ["phone", PHONE],
  ["tablet", TABLET],
])(
  "keeps the long strip's Reading mode in the same row on an Android %s",
  async (_device, size) => {
    await openSheet("android", size);

    await chooseMode("Long strip");

    await expect
      .element(page.getByRole("combobox", { name: "Reading mode" }))
      .toHaveTextContent("Long strip");
    expect(
      page.getByRole("button", { name: /^Reading mode/ }).elements(),
    ).toHaveLength(0);
  },
);

test.each([
  ["macos", PHONE],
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
