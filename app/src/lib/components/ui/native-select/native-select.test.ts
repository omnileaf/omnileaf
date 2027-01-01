import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import NativeSelectHarness from "./NativeSelectHarness.svelte";

interface SelectLook {
  readonly platform: Platform;
  readonly corner: string;
  readonly edge: string;
  readonly fill: string;
}

const LOOKS: readonly SelectLook[] = [
  {
    platform: "linux",
    corner: "22px",
    edge: "--input-border",
    fill: "--input-fill",
  },
  {
    platform: "android",
    corner: "4px",
    edge: "--android-outline",
    fill: "transparent",
  },
  { platform: "ios", corner: "10px", edge: "transparent", fill: "--ios-fill" },
  { platform: "macos", corner: "6px", edge: "--input", fill: "transparent" },
  {
    platform: "windows",
    corner: "4px",
    edge: "--windows-stroke",
    fill: "--windows-control",
  },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const look of LOOKS) {
  test(`draws the ${look.platform} select with its own corners, edge and fill`, async () => {
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    await render(NativeSelectHarness);

    const field = page.getByRole("combobox", { name: "Rescan folders" });
    const style = getComputedStyle(field.element());

    expect(style.borderTopLeftRadius).toBe(look.corner);
    expect(style.borderTopColor).toBe(resolvedColour(look.edge, "color"));
    expect(style.backgroundColor).toBe(
      resolvedColour(look.fill, "backgroundColor"),
    );
  });
}

test("sets the chosen value at 14px in regular weight", async () => {
  await render(NativeSelectHarness);

  const style = getComputedStyle(
    page.getByRole("combobox", { name: "Rescan folders" }).element(),
  );

  expect(style.fontSize).toBe("14px");
  expect(style.fontWeight).toBe("400");
});

test("shows the value it is given and takes the one picked from the list", async () => {
  await render(NativeSelectHarness);
  const field = page.getByRole("combobox", { name: "Rescan folders" });
  await expect.element(field).toHaveValue("day");

  await field.selectOptions("Every week");

  await expect.element(field).toHaveValue("week");
});

test.each(["linux", "android"] as const)(
  "marks a choice written in another language with it on %s",
  async (platform) => {
    followCorePlatform(platform);
    await render(NativeSelectHarness);
    const field = page.getByRole("combobox", { name: "Rescan folders" });
    if (platform === "android") {
      await field.click();
    }

    const words = [...document.querySelectorAll("option, [role=option]")].map(
      (option) => option.querySelector("span") ?? option,
    );

    expect(
      words.map((one) => [one.textContent.trim(), one.getAttribute("lang")]),
    ).toEqual([
      ["Every day", null],
      ["Every week", "en-GB"],
    ]);
  },
);

test("opens the app's own menu on Android and takes the choice picked there", async () => {
  followCorePlatform("android");
  await render(NativeSelectHarness);
  const field = page.getByRole("combobox", { name: "Rescan folders" });

  await field.click();
  const menu = page.getByRole("listbox", { name: "Rescan folders" });
  await expect.element(menu).toBeVisible();
  await expect
    .element(menu.getByRole("option", { selected: true }))
    .toHaveTextContent("Every day");
  await menu.getByRole("option", { name: "Every week" }).click();

  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(field).toHaveTextContent("Every week");
  expect(document.querySelector("select")).toBeNull();
});

test.each([
  ["phone", 390, 844],
  ["tablet", 1024, 768],
] as const)(
  "ends an Android %s's select field with Material's dropdown arrow",
  async (_, width, height) => {
    await page.viewport(width, height);
    followCorePlatform("android");
    const { container } = await render(NativeSelectHarness);

    expect(container.querySelector("svg")).toBeNull();
    expect(
      container.querySelector("[data-icon]")?.getAttribute("data-icon"),
    ).toBe("arrow-drop-down");
  },
);

test("draws its own chevron at the end of an iPhone's select field", async () => {
  await page.viewport(390, 844);
  followCorePlatform("ios");
  const { container } = await render(NativeSelectHarness);

  expect(container.querySelector("svg")).toBeNull();
  expect(
    container.querySelector("[data-icon]")?.getAttribute("data-icon"),
  ).toBe("chevron-down");
});

for (const platform of ["linux", "macos", "windows"] as const) {
  test(`keeps Lucide's chevron at the end of the ${platform} select field`, async () => {
    await page.viewport(390, 844);
    followCorePlatform(platform);
    const { container } = await render(NativeSelectHarness);

    expect(container.querySelector("svg.lucide-chevron-down")).not.toBeNull();
    expect(container.querySelector("[data-icon]")).toBeNull();
  });
}

const ANDROID_TABLETS = [
  { width: 820, height: 1180 },
  { width: 1280, height: 800 },
] as const;

async function openDropDownAt(size: {
  readonly width: number;
  readonly height: number;
}): Promise<{ menu: Element; chosen: Element; other: Element }> {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(NativeSelectHarness);
  await page.getByRole("combobox", { name: "Rescan folders" }).click();
  const menu = page.getByRole("listbox", { name: "Rescan folders" });
  await expect.element(menu).toBeVisible();
  return {
    menu: menu.element(),
    chosen: menu.getByRole("option", { selected: true }).element(),
    other: menu.getByRole("option", { selected: false }).element(),
  };
}

function wordsStartOf(option: Element): number {
  const words = option.querySelector("span");
  if (words === null) {
    throw new Error("the option drew no words");
  }
  return words.getBoundingClientRect().left;
}

test.each(ANDROID_TABLETS)(
  "opens an Android tablet's drop-down at $width as the phone's menu, the chosen row a pill led by its check",
  async (size) => {
    const { menu, chosen, other } = await openDropDownAt(size);
    const check = chosen.querySelector("[data-icon=check]");

    expect(getComputedStyle(menu).borderTopLeftRadius).toBe("16px");
    expect(getComputedStyle(menu).padding).toBe("4px");
    expect(getComputedStyle(chosen).borderTopLeftRadius).toBe("12px");
    expect(getComputedStyle(chosen).backgroundColor).toBe("rgb(208, 232, 215)");
    expect(getComputedStyle(chosen).columnGap).toBe("12px");
    expect(getComputedStyle(other).fontSize).toBe("16px");
    expect(getComputedStyle(other).fontWeight).toBe("400");
    expect(other.getBoundingClientRect().height).toBeCloseTo(48, 0);
    expect(check?.getBoundingClientRect().width).toBe(20);
    expect(check?.getBoundingClientRect().right).toBeLessThan(
      wordsStartOf(chosen),
    );
  },
);

test.each(ANDROID_TABLETS)(
  "edges an Android tablet's drop-down at $width and lines every choice up with the chosen one",
  async (size) => {
    const { menu, chosen, other } = await openDropDownAt(size);

    expect(getComputedStyle(menu).borderTopWidth).toBe("1px");
    expect(getComputedStyle(menu).borderTopColor).toBe(
      resolvedColour("--border", "color"),
    );
    expect(wordsStartOf(other)).toBeCloseTo(wordsStartOf(chosen), 0);
  },
);

test("starts an Android phone drop-down's other choices at the menu's inset, without an edge", async () => {
  const { menu, chosen, other } = await openDropDownAt({
    width: 390,
    height: 844,
  });

  expect(getComputedStyle(menu).borderTopWidth).toBe("0px");
  expect(wordsStartOf(other)).toBeLessThan(wordsStartOf(chosen));
});
