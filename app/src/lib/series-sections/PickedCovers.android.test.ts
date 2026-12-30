import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { book } from "#lib/series/book-fixture.ts";

import PickedCoversHarness from "./PickedCoversHarness.svelte";

const PHONE = { width: 412, height: 915 } as const;
const TABLET = { width: 820, height: 1180 } as const;
const PHONE_ON_ITS_SIDE = { width: 915, height: 412 } as const;
const WIDER_THAN_A_PHONE = [
  ["a tablet", TABLET],
  ["a phone on its side", PHONE_ON_ITS_SIDE],
] as const;
const VOLUMES = [volume(1), volume(2), volume(3), volume(4)];

beforeEach(() => {
  followCorePlatform("android");
  mockIPC((command) =>
    command === "preview_removal"
      ? { books: 1, files: 1, folders: 1 }
      : undefined,
  );
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
});

function volume(first: number): SeriesBook {
  return { ...book(first), kind: "volume", numbers: { first, last: first } };
}

function coverLinks(): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("link");
}

function pickBoxes(): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("checkbox");
}

async function focusOn(locator: Locator): Promise<void> {
  await expect.element(locator).toBeVisible();
  const element = locator.element();
  if (element instanceof HTMLElement) {
    element.focus();
  }
}

async function pick(first: number, ...others: number[]): Promise<void> {
  await focusOn(coverLinks().nth(first));
  await userEvent.keyboard("[Space]");
  await expect.element(pickBoxes().nth(first)).toBeChecked();
  for (const other of others) {
    await pickBoxes().nth(other).click();
  }
}

for (const [screen, size] of [
  ["a phone", PHONE],
  ...WIDER_THAN_A_PHONE,
] as const) {
  test(`starts picking from a cover not connected when Space is pressed on ${screen}`, async () => {
    await page.viewport(size.width, size.height);
    const onNotConnected = vi.fn();
    await render(PickedCoversHarness, {
      books: [{ ...volume(1), file: { kind: "notConnected" } }, volume(2)],
      onNotConnected,
    });
    await focusOn(page.getByRole("button", { name: /^Volume 1 / }));

    await userEvent.keyboard("[Space]");

    await expect.element(pickBoxes().first()).toBeChecked();
    await expect.element(pickBoxes().first()).toHaveFocus();
    expect(onNotConnected).not.toHaveBeenCalled();
  });
}

test("still says why a cover not connected stays shut when Return is pressed", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const onNotConnected = vi.fn();
  await render(PickedCoversHarness, {
    books: [{ ...volume(1), file: { kind: "notConnected" } }],
    onNotConnected,
  });
  await focusOn(page.getByRole("button", { name: /^Volume 1 / }));

  await userEvent.keyboard("{Enter}");

  expect(onNotConnected).toHaveBeenCalledOnce();
});

for (const [screen, size] of WIDER_THAN_A_PHONE) {
  test(`offers Bookmark and Delete for picked covers on ${screen}`, async () => {
    await page.viewport(size.width, size.height);
    await render(PickedCoversHarness, { books: VOLUMES });

    await pick(0);

    const bar = page.getByRole("group", { name: "Selected books" });
    await expect
      .element(bar.getByRole("button", { name: "Bookmark", exact: true }))
      .toBeVisible();
    await expect
      .element(bar.getByRole("button", { name: "Delete", exact: true }))
      .toBeVisible();
  });
}
