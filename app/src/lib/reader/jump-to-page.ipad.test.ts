import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import JumpToPage from "./JumpToPage.svelte";

const HELD = [
  ["upright", { width: 834, height: 1194 }],
  ["on its side", { width: 1180, height: 820 }],
] as const;
const PHONE = { width: 390, height: 844 };
const MIN_TARGET = 44;

function nothing(): void {}

async function open(
  platform: Platform,
  size: typeof PHONE,
  isDark = true,
): Promise<HTMLElement> {
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(size.width, size.height);
  await render(JumpToPage, {
    isOpen: true,
    isDark,
    pageCount: 12,
    onJump: nothing,
    onClose: nothing,
    onReturnFocus: nothing,
  });
  const dialog = page.getByRole("dialog", { name: "Jump to page" });
  await expect.element(dialog).toBeVisible();
  const element = dialog.element();
  if (!(element instanceof HTMLElement)) {
    throw new TypeError("the dialog is no element");
  }
  return element;
}

function boxOf(name: string): DOMRect {
  return page.getByRole("button", { name }).element().getBoundingClientRect();
}

function darkFill(): string {
  const holder = document.createElement("div");
  holder.dataset.theme = "dark";
  document.body.append(holder);
  const probe = document.createElement("div");
  probe.className = "bg-native-dialog";
  holder.append(probe);
  const { backgroundColor } = getComputedStyle(probe);
  holder.remove();
  return backgroundColor;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

for (const [held, size] of HELD) {
  test(`asks for a page in an alert as dark as the reader's bars on an iPad ${held}`, async () => {
    const dialog = await open("ios", size);

    expect(getComputedStyle(dialog).backgroundColor).toBe(darkFill());
    expect(darkFill()).not.toBe(
      resolvedColour("--native-color-dialog", "backgroundColor"),
    );
  });

  test(`gives both answers half the alert each on an iPad ${held}`, async () => {
    await open("ios", size);

    const cancel = boxOf("Cancel");
    const go = boxOf("Jump");

    expect(cancel.width).toBe(go.width);
    expect(cancel.y).toBe(go.y);
    expect(cancel.right).toBeLessThan(go.x);
    expect(cancel.height).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(cancel.height).toBe(go.height);
  });
}

test("keeps the alert light over an iPad's light controls", async () => {
  const dialog = await open("ios", { width: 834, height: 1194 }, false);

  expect(getComputedStyle(dialog).backgroundColor).not.toBe(darkFill());
});

test.each<[Platform, typeof PHONE]>([
  ["ios", PHONE],
  ["macos", { width: 1180, height: 820 }],
  ["android", { width: 1280, height: 800 }],
])("leaves the box as it is on %s at %o", async (platform, size) => {
  const dialog = await open(platform, size);

  expect(dialog.dataset.theme).toBeUndefined();
});
