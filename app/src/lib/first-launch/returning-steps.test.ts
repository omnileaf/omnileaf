import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform, RestorePreview } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import BackupsHereStep from "./BackupsHereStep.svelte";
import WelcomeBackStep from "./WelcomeBackStep.svelte";
import WelcomeStep from "./WelcomeStep.svelte";
import YourBackupStep from "./YourBackupStep.svelte";

const PHONE = { width: 390, height: 844 } as const;
const ROW_HEIGHT = 72;
const PREVIEW: RestorePreview = {
  madeAtMs: new Date(2026, 11, 20, 14, 2).getTime(),
  utcOffsetMinutes: 0,
  device: "Sample Phone",
  holds: { books: 1_204, bookmarks: 86, categories: 12, tags: 14 },
  newestHistoryAtMs: null,
  readSince: true,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function onPhone(platform: Platform = "android"): Promise<void> {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform(platform);
}

function yourBackup(change: Partial<Parameters<typeof props>[0]> = {}) {
  return render(YourBackupStep, props(change));
}

function props(change: {
  preview?: RestorePreview;
  isRestoring?: boolean;
  usesStandIns?: boolean;
}) {
  return {
    preview: PREVIEW,
    isRestoring: false,
    isChoosing: false,
    hourCycle: "h23" as const,
    usesStandIns: false,
    onBack: () => undefined,
    onRestore: () => undefined,
    onChooseAnother: () => undefined,
    ...change,
  };
}

test("offers I've used Omnileaf before only where it leads somewhere", async () => {
  await onPhone();
  const onUsedBefore = vi.fn();
  const offered = await render(WelcomeStep, {
    device: "phone",
    onNext: () => undefined,
    onUsedBefore,
  });
  await offered
    .getByRole("button", { name: "I’ve used Omnileaf before" })
    .click();
  expect(onUsedBefore).toHaveBeenCalledOnce();
  await offered.unmount();

  const plain = await render(WelcomeStep, {
    device: "phone",
    onNext: () => undefined,
  });
  expect(plain.getByRole("button").elements()).toHaveLength(1);
});

test("draws both ways back as rows of at least 72px, the sync one turned off", async () => {
  await onPhone();
  const onRestoreFile = vi.fn();
  const screen = await render(WelcomeBackStep, {
    isChoosing: false,
    onBack: () => undefined,
    onRestoreFile,
    onStartFresh: () => undefined,
  });

  const rows = screen.getByRole("list").getByRole("button");
  const [sync, file] = rows.elements();
  expect(sync?.matches(":disabled")).toBe(true);
  expect(sync?.textContent).toContain("Coming later");
  for (const row of [sync, file]) {
    expect(row?.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      ROW_HEIGHT,
    );
  }
  await rows.nth(1).click();
  expect(onRestoreFile).toHaveBeenCalledOnce();
});

test("chooses no second file while one is being read", async () => {
  await onPhone();
  const onRestoreFile = vi.fn();
  const screen = await render(WelcomeBackStep, {
    isChoosing: true,
    onBack: () => undefined,
    onRestoreFile,
    onStartFresh: () => undefined,
  });

  const row = screen.getByRole("button", { name: /Restore a backup file/ });
  await expect.element(row).toHaveAttribute("aria-busy", "true");
  (row.element() as HTMLElement).click();

  expect(onRestoreFile).not.toHaveBeenCalled();
});

test("tells when, where and what the backup is, without a warning", async () => {
  await onPhone();
  const screen = await yourBackup();

  const facts = [...screen.container.querySelectorAll("dl > div")].map((row) =>
    row.textContent.replaceAll(/\s+/gu, " ").trim(),
  );
  expect(facts).toEqual([
    expect.stringMatching(/^Made .*2026, 14:02 · Sample Phone$/u),
    "Holds Progress for 1,204 books · 86 bookmarks · 12 categories · 14 tags",
  ]);
  expect(screen.container.textContent).not.toContain("replaces");
  expect(screen.container.textContent).not.toContain("You’ve read since then");
});

test("tells no number when the backup's own 18+ choice hides them or under Screenshot mode", async () => {
  await onPhone();
  const uncounted = "Progress, bookmarks, history, categories and tags";
  const hidden = await yourBackup({ preview: { ...PREVIEW, holds: null } });
  await expect.element(hidden.getByText(uncounted)).toBeVisible();
  await hidden.unmount();

  const standIns = await yourBackup({ usesStandIns: true });

  await expect.element(standIns.getByText(uncounted)).toBeVisible();
  expect(standIns.container.textContent).not.toContain("Sample Phone");
});

test("leaves out Made for a backup that says neither when nor where", async () => {
  await onPhone();
  const screen = await yourBackup({
    preview: { ...PREVIEW, madeAtMs: null, device: null },
  });

  expect(screen.container.querySelectorAll("dl > div")).toHaveLength(1);
});

test("shows a spinner with Restoring… and turns off the other button", async () => {
  await onPhone();
  const screen = await yourBackup({ isRestoring: true });

  await expect
    .element(screen.getByRole("button", { name: "Restoring…" }))
    .toHaveAttribute("aria-busy", "true");
  await expect
    .element(screen.getByRole("button", { name: "Choose another file" }))
    .toBeDisabled();
});

test("dates the backup at home by the day in its name, whatever the time zone", async () => {
  await onPhone();
  const screen = await render(BackupsHereStep, {
    location: "Internal storage › Documents › Omnileaf",
    madeOn: "2026-10-12",
    presses: { beganAt: 0 },
    isRestoring: false,
    isChanging: false,
    onBack: () => undefined,
    onRestoreNewest: () => undefined,
    onStartNew: () => undefined,
    onChange: () => undefined,
  });

  await expect
    .element(screen.getByText(/October 12, 2026|12 October 2026/u))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Home folder" }))
    .toBeEnabled();
});
