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
  { platform: "linux", corner: "8px", edge: "--input", fill: "transparent" },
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

test("ends an Android phone's select field with Material's dropdown arrow", async () => {
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { container } = await render(NativeSelectHarness);

  expect(container.querySelector("svg")).toBeNull();
  expect(
    container.querySelector("[data-icon]")?.getAttribute("data-icon"),
  ).toBe("arrow-drop-down");
});

for (const platform of ["ios", "linux", "macos", "windows"] as const) {
  test(`keeps Lucide's chevron at the end of the ${platform} select field`, async () => {
    await page.viewport(390, 844);
    followCorePlatform(platform);
    const { container } = await render(NativeSelectHarness);

    expect(container.querySelector("svg.lucide-chevron-down")).not.toBeNull();
    expect(container.querySelector("[data-icon]")).toBeNull();
  });
}

test("keeps Lucide's chevron at the end of an Android tablet's select field", async () => {
  await page.viewport(1024, 768);
  followCorePlatform("android");
  const { container } = await render(NativeSelectHarness);

  expect(container.querySelector("svg.lucide-chevron-down")).not.toBeNull();
});
