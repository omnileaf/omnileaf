import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import LibrarySearchEntry from "./LibrarySearchEntry.svelte";

interface FieldLook {
  readonly platform: Platform;
  readonly corner: string;
  readonly height: number;
  readonly fill: string;
  readonly edge: string | null;
}

const DESKTOP_WINDOW = { width: 1280, height: 800 } as const;

const LOOKS: readonly FieldLook[] = [
  {
    platform: "linux",
    corner: "22px",
    height: 36,
    fill: "--input-fill",
    edge: "--input-border",
  },
  {
    platform: "android",
    corner: "9999px",
    height: 40,
    fill: "--android-container-high",
    edge: null,
  },
  {
    platform: "macos",
    corner: "6px",
    height: 28,
    fill: "transparent",
    edge: "--input",
  },
  {
    platform: "windows",
    corner: "4px",
    height: 32,
    fill: "--windows-control",
    edge: "--windows-stroke",
  },
];

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

for (const look of LOOKS) {
  test(`draws the library search field the ${look.platform} way`, async () => {
    await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
    document.documentElement.dataset.platform = look.platform;
    document.documentElement.dataset.theme = "light";
    await render(LibrarySearchEntry, { platform: look.platform });

    const field = page
      .getByRole("searchbox", { name: "Search your library" })
      .element().parentElement;
    if (field === null) {
      throw new Error("the search box sits in no field");
    }
    const style = getComputedStyle(field);

    expect(style.borderTopLeftRadius).toBe(look.corner);
    expect(field.getBoundingClientRect().height).toBeCloseTo(look.height, 0);
    expect(style.backgroundColor).toBe(
      resolvedColour(look.fill, "backgroundColor"),
    );
    if (look.edge === null) {
      expect(style.borderTopWidth).toBe("0px");
    } else {
      expect(style.borderTopColor).toBe(resolvedColour(look.edge, "color"));
    }
  });
}

test("leaves iOS with the search button alone, as its tab bar sits at the top", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
  document.documentElement.dataset.platform = "ios";
  await render(LibrarySearchEntry, { platform: "ios" });

  await expect
    .element(page.getByRole("link", { name: "Search" }))
    .toBeVisible();
  expect(
    page.getByRole("searchbox", { name: "Search your library" }).query(),
  ).toBeNull();
});

test("fills the field faintly in the dark theme", async () => {
  await page.viewport(DESKTOP_WINDOW.width, DESKTOP_WINDOW.height);
  document.documentElement.dataset.platform = "linux";
  document.documentElement.dataset.theme = "dark";
  await render(LibrarySearchEntry, { platform: "linux" });

  const field = page
    .getByRole("searchbox", { name: "Search your library" })
    .element().parentElement;

  expect(field && getComputedStyle(field).backgroundColor).toBe(
    resolvedColour("oklch(1 0 0 / 7.5%)", "backgroundColor"),
  );
});
