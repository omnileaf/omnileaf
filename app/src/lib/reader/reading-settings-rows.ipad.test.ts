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

const SettingsWithAppContext = WithAppContext<{ platform: "ios" }>;

const MARGIN = 16;
const ROW = 54;
const TARGET = 44;
const KNOB = { width: 37, height: 24 };
const CLEAR = "rgba(0, 0, 0, 0)";
const HELD = [
  { held: "upright", width: 834, height: 1194, role: "dialog" },
  { held: "on its side", width: 1180, height: 820, role: "complementary" },
] as const;

async function openSettings(
  screen: (typeof HELD)[number],
  theme: "light" | "dark" = "dark",
): Promise<HTMLElement> {
  document.body.replaceChildren();
  localStorage.clear();
  followCorePlatform("ios");
  document.documentElement.dataset.theme = theme;
  await page.viewport(screen.width, screen.height);
  await render(SettingsWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { platform: "ios" },
  });
  return asElement(
    page.getByRole(screen.role, { name: "Reading settings" }).element(),
  );
}

function asElement(element: Element | null | undefined): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the settings drew no element");
  }
  return element;
}

function rowOf(field: string): HTMLElement {
  return asElement(
    page
      .getByRole("combobox", { name: field, exact: true })
      .element()
      .closest('[data-slot="setting-row"]'),
  );
}

function plateOf(row: Element): HTMLElement {
  let at = row.parentElement;
  while (at !== null && getComputedStyle(at).backgroundColor === CLEAR) {
    at = at.parentElement;
  }
  return asElement(at);
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
  localStorage.clear();
});

for (const screen of HELD) {
  test(`sorts an iPad's settings ${screen.held} into tabs a finger can hit`, async () => {
    await openSettings(screen);
    const tabs = page.getByRole("tab").elements();

    expect(tabs.map((tab) => tab.textContent.trim())).toEqual([
      "Page",
      "Controls",
      "Session",
    ]);
    for (const tab of tabs) {
      expect(tab.getBoundingClientRect().height).toBeGreaterThanOrEqual(TARGET);
    }
  });

  for (const theme of ["dark", "light"] as const) {
    test(`stands an iPad's rows ${screen.held} on a plate over the grouped ground in ${theme}`, async () => {
      const settings = await openSettings(screen, theme);
      const plate = plateOf(rowOf("Preset"));
      const ground = getComputedStyle(settings).backgroundColor;

      expect(ground).toBe(
        resolvedColour("--native-color-grouped-sheet", "backgroundColor"),
      );
      expect(getComputedStyle(plate).backgroundColor).toBe(
        resolvedColour("--native-color-sheet-group", "backgroundColor"),
      );
      expect(plateOf(rowOf("Reading mode"))).toBe(plate);
      expect(
        plate.getBoundingClientRect().left -
          settings.getBoundingClientRect().left -
          settings.clientLeft,
      ).toBeCloseTo(MARGIN, 0);
    });
  }

  test(`draws an iPad's choices ${screen.held} as rows with their value and a chevron`, async () => {
    await openSettings(screen);
    const row = rowOf("Page layout");

    expect(row.getBoundingClientRect().height).toBeCloseTo(ROW, 0);
    expect(row.querySelector('[data-icon="chevron-right"]')).not.toBeNull();
    expect(
      getComputedStyle(asElement(row.querySelector("label"))).fontSize,
    ).toBe("17px");
  });

  test(`draws an iPad's light sliders ${screen.held} with the switch's white knob`, async () => {
    await openSettings(screen);
    const knob = page
      .getByRole("slider", { name: "Brightness" })
      .element()
      .parentElement?.querySelector("[data-progress-thumb]")
      ?.getBoundingClientRect();

    expect([knob?.width, knob?.height]).toEqual([KNOB.width, KNOB.height]);
  });

  test(`names an iPad's plates ${screen.held} above them`, async () => {
    await openSettings(screen);
    await showReadingSettingsTab("Controls");
    const heading = page.getByRole("heading", { name: "Pages", level: 3 });

    expect(heading.element().getBoundingClientRect().bottom).toBeCloseTo(
      plateOf(rowOf("Tap zones")).getBoundingClientRect().top,
      0,
    );
  });

  test(`closes an iPad's settings ${screen.held} with Done`, async () => {
    await openSettings(screen);
    const done = page.getByRole("button", { name: "Done", exact: true });
    expect(
      done.element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(TARGET);
    await done.click();

    await expect
      .element(page.getByRole(screen.role, { name: "Reading settings" }))
      .not.toBeInTheDocument();
  });
}
