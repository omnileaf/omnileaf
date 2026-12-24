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

function group(name: string): HTMLElement {
  return asElement(page.getByRole("radiogroup", { name }).element());
}

function label(text: string): HTMLElement {
  return asElement(page.getByText(text, { exact: true }).first().element());
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("draws Android's phone settings as one row of 40px pills under their label", async () => {
  await openSheet("android");

  const layout = group("Page layout").getBoundingClientRect();
  const sheetBody = group("Page layout").parentElement?.getBoundingClientRect();
  const segments = page.getByRole("radio").elements();
  const automatic = asElement(
    page.getByRole("radio", { name: /^Automatic/ }).element(),
  );

  expect(automatic.getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(
    label("Page layout").getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(layout.top);
  expect(sheetBody?.width).toBeGreaterThanOrEqual(layout.width);
  expect(
    new Set(
      Array.from(group("Page layout").children)
        .filter((child) => child.getAttribute("role") === "radio")
        .map((child) => Math.round(child.getBoundingClientRect().top)),
    ).size,
  ).toBe(1);

  await showReadingSettingsTab("Controls");
  segments.push(...page.getByRole("radio").elements());
  expect(segments.length).toBeGreaterThan(8);
});

test.each([
  ["android", TABLET],
  ["ios", PHONE],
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

test("greys out My pace on Android when the series has no pace to follow", async () => {
  await openSheet("android", PHONE, false);
  await chooseMode("Long strip");
  await showReadingSettingsTab("Controls");

  const myPace = page.getByRole("radio", { name: /^My pace/ });

  await expect.element(myPace).toBeDisabled();
  const greyed = getComputedStyle(asElement(myPace.element()));
  expect(greyed.backgroundColor).toBe("rgba(44, 53, 46, 0.1)");
  expect(greyed.color).toBe("rgba(44, 53, 46, 0.38)");
  const radios = Array.from(
    asElement(myPace.element()).parentElement?.children ?? [],
  );
  const enabled = asElement(radios.at(-1) ?? myPace.element());
  expect(enabled).not.toBe(myPace.element());
  expect(getComputedStyle(enabled).opacity).toBe("1");
});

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

test("sets Android's section headings at 14 over 20 in medium weight and the accent", async () => {
  await openSheet("android");
  await showReadingSettingsTab("Controls");
  const style = getComputedStyle(heading("Pages"));

  expect(style.fontSize).toBe("14px");
  expect(style.lineHeight).toBe("20px");
  expect(style.fontWeight).toBe("500");
  expect(style.color).toBe(accentColour());
});

test("sets Android's settings flush at 16px with no dividers between them", async () => {
  await openSheet("android");

  expect(group("Page layout").getBoundingClientRect().left).toBeCloseTo(16, 0);
  expect(new Set(settingRowEdges())).toEqual(new Set(["0px 0px"]));
  await showReadingSettingsTab("Controls");
  expect(heading("Pages").getBoundingClientRect().left).toBeCloseTo(16, 0);
  expect(new Set(settingRowEdges())).toEqual(new Set(["0px 0px"]));
});

test.each([
  ["android", TABLET],
  ["ios", PHONE],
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

function modeSelect(): HTMLElement {
  return asElement(
    page.getByRole("combobox", { name: "Reading mode" }).element(),
  );
}

test("draws Android's Reading mode as a 56px outlined select with its label on the outline", async () => {
  await openSheet("android");

  const select = modeSelect();
  const box = select.getBoundingClientRect();
  const title = label("Reading mode").getBoundingClientRect();

  expect(box.height).toBeCloseTo(56, 0);
  expect(getComputedStyle(select).borderRadius).toBe("4px");
  expect(Math.abs(title.top + title.height / 2 - box.top)).toBeLessThanOrEqual(
    1,
  );
  expect(box.width).toBeCloseTo(
    group("Page layout").getBoundingClientRect().width,
    0,
  );
});

test("keeps a long Reading mode label clear of its one chevron", async () => {
  await openSheet("android");
  const select = modeSelect();
  const shownMode = select.querySelector("span");
  const field = select.parentElement;

  expect(shownMode).not.toBeNull();
  expect(shownMode && getComputedStyle(shownMode).textOverflow).toBe(
    "ellipsis",
  );
  expect(
    Number.parseFloat(getComputedStyle(select).paddingInlineEnd),
  ).toBeGreaterThanOrEqual(34);
  expect(field?.querySelectorAll("svg, [data-icon]")).toHaveLength(1);
});

test("still changes the reading mode from Android's outlined select", async () => {
  await openSheet("android");

  await chooseMode("Right to left");

  await expect
    .element(page.getByRole("combobox", { name: "Reading mode" }))
    .toHaveTextContent("Right to left");
});

test.each([
  ["android", TABLET],
  ["ios", PHONE],
  ["linux", PHONE],
] as const)(
  "keeps %s's reading mode beside its label in the shared select",
  async (platform, size) => {
    await openSheet(platform, size);

    expect(document.querySelector('[data-slot="outlined-select"]')).toBeNull();
  },
);

async function openAndroidStripSheet(): Promise<void> {
  await openSheet("android");
  await chooseMode("Long strip");
}

function modeRow(): HTMLElement {
  return asElement(
    page.getByRole("button", { name: /^Reading mode/ }).element(),
  );
}

test("draws Android's long strip Reading mode as a two-line row with the current mode under its title", async () => {
  await openAndroidStripSheet();

  const row = modeRow();
  const box = row.getBoundingClientRect();
  const title = label("Reading mode").getBoundingClientRect();
  const current = label("Long strip").getBoundingClientRect();

  expect(row.getAttribute("aria-haspopup")).toBe("dialog");
  expect(
    page.getByRole("combobox", { name: "Reading mode" }).elements(),
  ).toHaveLength(0);
  expect(box.height).toBeGreaterThanOrEqual(72);
  expect(title.left - box.left).toBeCloseTo(16, 0);
  expect(current.top).toBeGreaterThanOrEqual(title.bottom - 1);
  expect(current.left).toBe(title.left);
  expect(box.width).toBeCloseTo(window.innerWidth, 0);
});

test("changes Android's long strip Reading mode from the choice dialog", async () => {
  await openAndroidStripSheet();

  await page.getByRole("button", { name: /^Reading mode/ }).click();
  await page
    .getByRole("dialog", { name: "Reading mode" })
    .getByRole("radio", { name: "Left to right" })
    .click();

  await expect
    .element(page.getByRole("combobox", { name: "Reading mode" }))
    .toHaveTextContent("Left to right");
  await expect
    .element(page.getByRole("dialog", { name: "Reading mode" }))
    .not.toBeInTheDocument();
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
  ["ios", PHONE],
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
