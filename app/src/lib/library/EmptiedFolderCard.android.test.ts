import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import EmptiedFolderCard from "./EmptiedFolderCard.svelte";

const OLD_COMICS: LibraryFolder = {
  id: "3" as LibraryFolder["id"],
  kind: "linked",
  name: "Old comics",
  location: "/storage/emulated/0/Old comics",
  isAvailable: true,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function bodyTypeOn(
  platform: Platform,
  size: { width: number; height: number },
): Promise<readonly string[]> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  await render(EmptiedFolderCard, {
    folder: OLD_COMICS,
    emptied: "foundEmpty",
    isBusy: false,
    onRescan: () => undefined,
    onRemove: () => undefined,
  });
  const body = page.getByText(/^Its books stay in your library/u).element();
  const style = getComputedStyle(body);
  return [style.fontSize, style.lineHeight];
}

test("sets a looks-empty card's words in Android's 14px body medium on a phone", async () => {
  expect(await bodyTypeOn("android", { width: 390, height: 844 })).toEqual([
    "14px",
    "20px",
  ]);
});

test("keeps a looks-empty card's words at the body size on an Android tablet", async () => {
  expect(await bodyTypeOn("android", { width: 820, height: 1180 })).toEqual([
    "16px",
    "24px",
  ]);
});

async function iconColourOn(
  size: { width: number; height: number },
  theme: "light" | "dark",
): Promise<{ icon: string; warning: string; onWarning: string }> {
  document.documentElement.dataset.theme = theme;
  await bodyTypeOn("android", size);
  const card = page
    .getByText(/^Its books stay in your library/u)
    .element()
    .closest("[data-slot=alert]");
  const icon =
    card?.querySelector(":scope > [data-icon], :scope > svg") ?? document.body;
  return {
    icon: getComputedStyle(icon).color,
    warning: resolvedColour("--color-warning", "color"),
    onWarning: resolvedColour("--color-on-warning", "color"),
  };
}

test("draws a looks-empty card's icon in the warning amber on a dark Android phone", async () => {
  const { icon, warning } = await iconColourOn(
    { width: 390, height: 844 },
    "dark",
  );

  expect(icon).toBe(warning);
});

test("keeps a looks-empty card's icon in the warning ink on a light Android phone", async () => {
  const { icon, onWarning } = await iconColourOn(
    { width: 390, height: 844 },
    "light",
  );

  expect(icon).toBe(onWarning);
});
