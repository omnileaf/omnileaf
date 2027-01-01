import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import NewCategoryDialog from "./NewCategoryDialog.svelte";

const DESKTOP_WINDOW = { width: 1280, height: 800 } as const;
const PHONE_WINDOW = { width: 390, height: 844 } as const;

const FIELD_COLOURS = [
  {
    platform: "linux",
    corner: "22px",
    edge: "--input-border",
    fill: "--input-fill",
    lift: "0px 0px 0px 0px",
  },
  {
    platform: "ios",
    corner: "8px",
    edge: "--input",
    fill: "transparent",
    lift: "0px 1px 2px 0px",
  },
  {
    platform: "windows",
    corner: "8px",
    edge: "--input",
    fill: "transparent",
    lift: "0px 1px 2px 0px",
  },
] as const;

interface FieldSize {
  readonly platform: Platform;
  readonly height: number;
  readonly text: string;
}

const FIELD_SIZES: readonly FieldSize[] = [
  { platform: "linux", height: 36, text: "14px" },
  { platform: "ios", height: 48, text: "17px" },
  { platform: "windows", height: 36, text: "14px" },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const { platform, corner, edge, fill, lift } of FIELD_COLOURS) {
  test(`draws the name field as the shadcn input on ${platform}`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = platform;
    document.documentElement.dataset.theme = "light";
    await render(NewCategoryDialog, {
      isOpen: true,
      onAdd: () => {},
      onClose: () => {},
    });

    const field = page
      .getByRole("textbox", { name: m.library_tabs_category_name() })
      .element();
    const style = getComputedStyle(field);

    expect(style.borderTopLeftRadius).toBe(corner);
    expect(style.borderTopColor).toBe(resolvedColour(edge, "color"));
    expect(style.backgroundColor).toBe(resolvedColour(fill, "backgroundColor"));
    expect(style.boxShadow).toContain(lift);
  });
}

for (const size of FIELD_SIZES) {
  test(`sizes the name field ${String(size.height)}px tall with ${size.text} text on ${size.platform}`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = size.platform;
    document.documentElement.dataset.theme = "light";
    await render(NewCategoryDialog, {
      isOpen: true,
      onAdd: () => {},
      onClose: () => {},
    });

    const field = page
      .getByRole("textbox", { name: m.library_tabs_category_name() })
      .element();

    expect(field.getBoundingClientRect().height).toBe(size.height);
    expect(getComputedStyle(field).fontSize).toBe(size.text);
  });
}

test("opens with the name field focused on an Android phone", async () => {
  await page.viewport(PHONE_WINDOW.width, PHONE_WINDOW.height);
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";

  await render(NewCategoryDialog, {
    isOpen: true,
    onAdd: () => {},
    onClose: () => {},
  });

  await expect
    .element(
      page.getByRole("textbox", { name: m.library_tabs_category_name() }),
    )
    .toHaveFocus();
});
