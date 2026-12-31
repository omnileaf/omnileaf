import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { book, chapter } from "#lib/series/book-fixture.ts";

import PickedCoversHarness from "./PickedCoversHarness.svelte";

const PHONE = { width: 412, height: 915 } as const;
const TABLET = { width: 820, height: 1180 } as const;
const PHONE_ON_ITS_SIDE = { width: 915, height: 412 } as const;
const WIDER_THAN_A_PHONE = [
  ["a tablet", TABLET],
  ["a phone on its side", PHONE_ON_ITS_SIDE],
] as const;
const VOLUMES = [volume(1), volume(2), volume(3), volume(4)];
const VOLUME_ONE_CHAPTERS = [inVolumeOne(1), inVolumeOne(2)];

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

function inVolumeOne(position: number): SeriesBook {
  return { ...chapter(position), volume: 1, section: "volumes" };
}

function coverLinks(): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("link");
}

function pickBoxes(): Locator {
  return page.getByRole("list", { name: "Volumes" }).getByRole("checkbox");
}

function question(): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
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

async function removePicked(): Promise<void> {
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await question().getByRole("button", { name: "Remove", exact: true }).click();
  await expect.element(question()).not.toBeInTheDocument();
}

function focusedCover(): string | undefined {
  return document.activeElement
    ?.closest("li")
    ?.textContent.match(/Volume \d/)?.[0];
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

test("keeps a volume's chapters apart and picked while an Android window narrows to a phone's width", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await render(PickedCoversHarness, {
    books: [...VOLUME_ONE_CHAPTERS, volume(3)],
  });
  await pick(0, 1);

  await page.viewport(PHONE.width, PHONE.height);

  await expect.element(page.getByText("2 selected")).toBeVisible();
  await expect.element(pickBoxes().nth(0)).toBeChecked();
  await expect.element(pickBoxes().nth(1)).toBeChecked();
  await expect.element(pickBoxes().nth(2)).not.toBeChecked();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect
    .element(question().getByText("2 books leave your library."))
    .toBeVisible();
});

test("gathers the chapters into their volume once picking ends on the narrowed window", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await render(PickedCoversHarness, {
    books: [...VOLUME_ONE_CHAPTERS, volume(3)],
  });
  await pick(0, 1);
  await page.viewport(PHONE.width, PHONE.height);
  await expect.element(page.getByText("2 selected")).toBeVisible();

  await userEvent.keyboard("{Escape}");

  await expect.poll(() => coverLinks().elements().length).toBe(2);
});

test("keeps a volume's chapters together and picked while an Android window widens past a phone's width", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  await render(PickedCoversHarness, {
    books: [...VOLUME_ONE_CHAPTERS, volume(3)],
  });
  await pick(0);

  await page.viewport(TABLET.width, TABLET.height);

  await expect
    .element(page.getByRole("group", { name: "Selected books" }))
    .toBeVisible();
  expect(pickBoxes().elements()).toHaveLength(2);
  await expect.element(pickBoxes().first()).toBeChecked();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect
    .element(question().getByText("2 books leave your library."))
    .toBeVisible();
});

test("gathers the chapters into their volume when another tab was opened while picking", async () => {
  const books = [...VOLUME_ONE_CHAPTERS, volume(3)];
  await page.viewport(TABLET.width, TABLET.height);
  const shown = await render(PickedCoversHarness, { books });
  await pick(0, 1);

  await shown.rerender({ books, section: "specials" });
  await page.viewport(PHONE.width, PHONE.height);
  await shown.rerender({ books, section: "volumes" });

  await expect.poll(() => coverLinks().elements().length).toBe(2);
});

test("offers no Delete when none of the picked covers is in sight to be removed", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const shown = await render(PickedCoversHarness, { books: VOLUMES });
  await pick(0);
  await shown.rerender({ books: VOLUMES, search: "3" });
  await expect.poll(() => pickBoxes().elements().length).toBe(1);

  await expect
    .element(page.getByRole("button", { name: "Delete", exact: true }))
    .toBeDisabled();
});

test("reads on for a picked cover that another order puts further down the list", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const shown = await render(PickedCoversHarness, { books: VOLUMES });
  await pick(0);

  await shown.rerender({
    books: VOLUMES.slice(1),
    furtherDown: VOLUMES.slice(0, 1),
  });

  await expect
    .element(page.getByRole("heading", { level: 2, name: "1 selected" }))
    .toBeVisible();
  await expect.element(pickBoxes().last()).toBeChecked();
});

test("picks no more covers from the keyboard while it asks about removing", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await render(PickedCoversHarness, { books: VOLUMES });
  await pick(0);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.element(question()).toBeVisible();

  await userEvent.keyboard("{Control>}a{/Control}");
  await question().getByRole("button", { name: "Cancel" }).click();

  await expect.element(question()).not.toBeInTheDocument();
  await expect.element(pickBoxes().nth(0)).toBeChecked();
  for (const other of [1, 2, 3]) {
    await expect.element(pickBoxes().nth(other)).not.toBeChecked();
  }
});

for (const [picked, next, place] of [
  [[0, 1], "Volume 3", "the cover after the removed ones"],
  [[3], "Volume 3", "the cover before when the last one is removed"],
  [[2, 0], "Volume 2", "the cover after the one picked last"],
] as const) {
  for (const [screen, size] of [
    ["a phone", PHONE],
    ["a tablet", TABLET],
  ] as const) {
    test(`gives the focus to ${place} on ${screen}`, async () => {
      await page.viewport(size.width, size.height);
      await render(PickedCoversHarness, { books: VOLUMES });
      const [first, ...others] = picked;
      await pick(first, ...others);

      await removePicked();

      await expect.poll(focusedCover).toBe(next);
    });
  }
}

test("gives the focus to the section when every cover in it is removed", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  await render(PickedCoversHarness, { books: VOLUMES, shown: "unread" });
  await pick(0, 1, 2, 3);

  await removePicked();

  await expect
    .poll(() => document.activeElement?.contains(coversList()))
    .toBe(true);
  expect(document.activeElement).not.toBe(document.body);
});

test("leaves the covers picked and the question asked meanwhile alone once a delete left behind is through", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const gone = Promise.withResolvers<undefined>();
  await render(PickedCoversHarness, { books: VOLUMES, removal: gone.promise });
  await pick(0);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await question().getByRole("button", { name: "Remove", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await expect.element(question()).not.toBeInTheDocument();
  await pickBoxes().nth(2).click();
  await pickBoxes().nth(0).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.element(question()).toBeVisible();

  gone.resolve(undefined);
  await expect.poll(() => pickBoxes().elements().length).toBe(3);

  await question().getByRole("button", { name: "Cancel" }).click();
  await expect
    .element(page.getByRole("checkbox", { name: "Volume 3", exact: true }))
    .toBeChecked();
});

function coversList(): Element {
  return page.getByRole("list", { name: "Volumes" }).element();
}
