import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { RestorePreview } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { StatusWords } from "./backup-words.ts";
import BackupStatusBlock from "./BackupStatusBlock.svelte";
import LinkFoldersCard from "./LinkFoldersCard.svelte";
import RestorePreviewDialog from "./RestorePreviewDialog.svelte";
import { SaveCopy } from "./save-copy.svelte.ts";
import SaveCopySheet from "./SaveCopySheet.svelte";

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function onAndroidPhone(): Promise<void> {
  followCorePlatform("android");
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
}

const AT_REST: StatusWords = {
  value: "Today, 14:02",
  valueTone: "plain",
  line: "Home › Backups",
  lineTone: "plain",
  lineAction: undefined,
  isLate: false,
  leftOut: undefined,
};

async function statusBlock(words: StatusWords) {
  const onLineAction = vi.fn();
  const onBatterySettings = vi.fn();
  const screen = await render(BackupStatusBlock, {
    words,
    onLineAction,
    onBatterySettings,
  });
  return { screen, onLineAction, onBatterySettings };
}

test("shows the last backup and where it went, with no button at rest", async () => {
  await onAndroidPhone();
  const { screen } = await statusBlock(AT_REST);

  await expect
    .element(screen.getByRole("heading", { name: "Last backup" }))
    .toBeVisible();
  await expect.element(screen.getByText("Today, 14:02")).toBeVisible();
  await expect.element(screen.getByText("Home › Backups")).toBeVisible();
  expect(screen.getByRole("button").elements()).toEqual([]);
});

test("offers Battery settings under a late backup", async () => {
  await onAndroidPhone();
  const { screen, onBatterySettings } = await statusBlock({
    ...AT_REST,
    value: "4 days ago",
    valueTone: "warning",
    isLate: true,
  });

  await expect
    .element(screen.getByText("Android didn’t run the last backups."))
    .toBeVisible();
  await screen.getByRole("button", { name: "Battery settings" }).click();

  expect(onBatterySettings).toHaveBeenCalledOnce();
});

test("offers to choose the folder again when it can't be reached, and another when it can't hold backups", async () => {
  await onAndroidPhone();
  const unreachable = await statusBlock({
    ...AT_REST,
    line: "Couldn’t save to Home › Backups",
    lineTone: "danger",
    lineAction: "chooseFolderAgain",
  });
  await unreachable.screen
    .getByRole("button", { name: "Choose the folder again" })
    .click();
  expect(unreachable.onLineAction).toHaveBeenCalledOnce();
  await unreachable.screen.unmount();

  const refused = await statusBlock({
    ...AT_REST,
    lineAction: "chooseFolder",
  });
  await expect
    .element(refused.screen.getByRole("button", { name: "Choose a folder" }))
    .toBeVisible();
});

const PREVIEW: RestorePreview = {
  madeAtMs: new Date(2026, 11, 20, 14, 2).getTime(),
  utcOffsetMinutes: 0,
  device: "Pixel 9 Pro",
  holds: { books: 1_204, bookmarks: 86, categories: 12, tags: 14 },
  newestHistoryAtMs: null,
  readSince: false,
};

test("asks once, with what the backup holds, and warns only when reading would be lost", async () => {
  await onAndroidPhone();
  const screen = await render(RestorePreviewDialog, {
    preview: PREVIEW,
    isRestoring: false,
    hourCycle: "h23",
    onRestore: () => undefined,
    onCancel: () => undefined,
  });

  await expect
    .element(page.getByRole("alertdialog", { name: "Restore this backup?" }))
    .toBeVisible();
  await expect
    .element(
      page.getByText(
        "Progress for 1,204 books · 86 bookmarks · 12 categories · 14 tags",
      ),
    )
    .toBeVisible();
  await expect.element(page.getByText(/· Pixel 9 Pro$/u)).toBeVisible();
  expect(
    page.getByText("You’ve read since then.", { exact: false }).elements(),
  ).toEqual([]);

  await screen.rerender({
    preview: { ...PREVIEW, holds: null, readSince: true },
  });

  await expect
    .element(
      page.getByText("Progress, bookmarks, history, categories and tags"),
    )
    .toBeVisible();
  await expect
    .element(
      page.getByText("You’ve read since then. That reading will be lost."),
    )
    .toBeVisible();
});

test("shows Restoring… on the button while the restore runs", async () => {
  await onAndroidPhone();
  await render(RestorePreviewDialog, {
    preview: PREVIEW,
    isRestoring: true,
    hourCycle: "h23",
    onRestore: () => undefined,
    onCancel: () => undefined,
  });

  await expect
    .element(page.getByRole("button", { name: "Restoring…" }))
    .toHaveAttribute("aria-disabled", "true");
  await expect
    .element(page.getByRole("button", { name: "Cancel" }))
    .toHaveAttribute("aria-disabled", "true");
});

test("lists each folder to link by name and where it was, with stand-ins under Screenshot mode", async () => {
  await onAndroidPhone();
  const onLink = vi.fn();
  const onPutOff = vi.fn();
  const folders = [
    { name: "Comics", place: "Internal storage" },
    { name: "Manga", place: "SD card" },
  ];
  const screen = await render(LinkFoldersCard, {
    folders,
    usesStandIns: false,
    isLinking: false,
    onLink,
    onPutOff,
  });

  await expect
    .element(screen.getByText("was Internal storage › Comics"))
    .toBeVisible();
  await screen.getByRole("button", { name: "Link Manga" }).click();
  await screen.getByRole("button", { name: "Not now" }).click();
  expect(onLink).toHaveBeenCalledOnce();
  expect(onPutOff).toHaveBeenCalledOnce();

  await screen.rerender({ usesStandIns: true });

  expect(screen.getByText("Comics", { exact: false }).elements()).toEqual([]);
  expect(screen.getByText("SD card", { exact: false }).elements()).toEqual([]);
});

test("asks to confirm a password only once one is typed, and shows it only while its eye is on", async () => {
  await onAndroidPhone();
  const copy = new SaveCopy(
    () => Promise.resolve({ status: "ok", data: { kind: "cancelled" } }),
    () => ({ show: () => undefined, withdraw: () => undefined }),
    () => false,
  );
  copy.open();
  await render(SaveCopySheet, { copy });

  const password = page.getByLabelText("Password (optional)");
  await expect.element(password).toHaveAttribute("type", "password");
  expect(page.getByLabelText("Confirm password").elements()).toEqual([]);
  expect(
    page
      .getByText("You’ll need it to restore. It can’t be recovered.")
      .elements(),
  ).toEqual([]);

  await userEvent.type(password, "harbour-gate");
  await expect.element(page.getByLabelText("Confirm password")).toBeVisible();
  await expect
    .element(
      page.getByText("You’ll need it to restore. It can’t be recovered."),
    )
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Save…" }))
    .toHaveAttribute("aria-disabled", "true");

  await userEvent.type(page.getByLabelText("Confirm password"), "harbor");
  await expect.element(page.getByText("Passwords don’t match.")).toBeVisible();

  await page.getByRole("button", { name: "Show the password" }).click();
  await expect.element(password).toHaveAttribute("type", "text");
  await expect
    .element(page.getByLabelText("Confirm password"))
    .toHaveAttribute("type", "password");
});

test("says a password can't be only spaces, in place of the muted line, and keeps Save… disabled", async () => {
  await onAndroidPhone();
  const copy = new SaveCopy(
    () => Promise.resolve({ status: "ok", data: { kind: "cancelled" } }),
    () => ({ show: () => undefined, withdraw: () => undefined }),
    () => false,
  );
  copy.open();
  await render(SaveCopySheet, { copy });

  await userEvent.type(page.getByLabelText("Password (optional)"), "   ");

  await expect
    .element(page.getByText("A password can’t be only spaces."))
    .toBeVisible();
  expect(
    page
      .getByText("You’ll need it to restore. It can’t be recovered.")
      .elements(),
  ).toEqual([]);
  await expect
    .element(page.getByRole("button", { name: "Save…" }))
    .toHaveAttribute("aria-disabled", "true");
});

test("keeps Save… filled, with its spinner, while the copy is saved", async () => {
  await onAndroidPhone();
  const copy = new SaveCopy(
    () => new Promise(() => undefined),
    () => ({ show: () => undefined, withdraw: () => undefined }),
    () => false,
  );
  copy.open();
  await render(SaveCopySheet, { copy });

  await page.getByRole("button", { name: "Save…" }).click();

  const saving = page.getByRole("button", { name: "Saving…" });
  await expect.element(saving).toBeVisible();
  await expect.element(saving).not.toHaveAttribute("aria-disabled");
  await expect
    .element(page.getByRole("button", { name: "Cancel" }))
    .toHaveAttribute("aria-disabled", "true");
});
