import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { NotificationAccess, RestorePreview } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { StatusWords } from "./backup-words.ts";
import type { LongJob, ShownJobs } from "./long-job.ts";
import BackupStatusBlock from "./BackupStatusBlock.svelte";
import LinkFoldersCard from "./LinkFoldersCard.svelte";
import { NotifyOffer } from "./notify-offer.svelte.ts";
import RestorePreviewDialog from "./RestorePreviewDialog.svelte";
import { SaveCopy } from "./save-copy.svelte.ts";
import SaveCopySheet from "./SaveCopySheet.svelte";

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const LONG_WORK_MS = 60_000;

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

async function statusBlock(
  words: StatusWords,
  jobs: ShownJobs = [undefined, undefined, undefined],
) {
  const onLineAction = vi.fn();
  const onBatterySettings = vi.fn();
  const screen = await render(BackupStatusBlock, {
    words,
    jobs,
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

const BACKING_UP: LongJob = {
  name: "Backing up",
  words: "Backing up…",
  percent: undefined,
  cancel: undefined,
};
const RESTORING: LongJob = {
  ...BACKING_UP,
  name: "Restoring",
  words: "Restoring…",
};

test("work that runs long takes the place of where the last backup went, each with its own bar", async () => {
  await onAndroidPhone();
  const cancel = vi.fn();
  const getting: LongJob = {
    name: "Getting the backup",
    words: "Getting the backup…",
    percent: 42,
    cancel,
  };
  const { screen } = await statusBlock(AT_REST, [
    BACKING_UP,
    undefined,
    getting,
  ]);
  const bars = screen.getByRole("progressbar");

  await expect.element(screen.getByText("Backing up…")).toBeVisible();
  await expect.element(screen.getByText("Getting the backup…")).toBeVisible();
  expect(screen.getByText("Home › Backups").elements()).toEqual([]);
  expect(
    bars.elements().map((bar) => bar.getAttribute("aria-valuenow")),
  ).toEqual([null, "42"]);
  await screen.getByRole("button", { name: "Cancel" }).click();
  expect(cancel).toHaveBeenCalledOnce();
});

test("the second of two jobs is not announced again when the first ends", async () => {
  await onAndroidPhone();
  const getting: LongJob = { ...BACKING_UP, words: "Getting the backup…" };
  const { screen } = await statusBlock(AT_REST, [
    BACKING_UP,
    undefined,
    getting,
  ]);
  const told: string[] = [];
  const watching = new MutationObserver((records) => {
    for (const { target } of records) {
      const status = (
        target instanceof Element ? target : target.parentElement
      )?.closest("[role=status]");
      told.push(status?.textContent.trim() ?? "");
    }
  });
  watching.observe(screen.container, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  await screen.rerender({ jobs: [undefined, undefined, getting] });
  await vi.waitFor(() => {
    expect(told.length).toBeGreaterThan(0);
  });
  watching.disconnect();

  expect(told.filter((words) => words !== "")).toEqual([]);
  await expect.element(screen.getByText("Getting the backup…")).toBeVisible();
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

test("says a copy is kept first over its bar, which stays in place as only the button names the restore", async () => {
  await onAndroidPhone();
  const shown = {
    preview: PREVIEW,
    isRestoring: true,
    hourCycle: "h23" as const,
    onRestore: () => undefined,
    onCancel: () => undefined,
  };
  const keeping: LongJob = {
    ...RESTORING,
    name: "Keeping a copy first",
    words: "Keeping a copy first…",
  };
  const screen = await render(RestorePreviewDialog, {
    ...shown,
    job: keeping,
    isKeepingCopy: true,
  });
  const top = () =>
    page.getByRole("progressbar").element().getBoundingClientRect().top;
  await expect
    .element(page.getByText("Keeping a copy first…"))
    .not.toHaveClass("sr-only");
  const before = top();

  await screen.rerender({ ...shown, job: RESTORING, isKeepingCopy: false });

  await expect
    .element(page.getByRole("progressbar", { name: "Restoring" }))
    .toBeVisible();
  expect(top()).toBe(before);
});

test("shows Undoing… on the button while a safety copy is brought back", async () => {
  await onAndroidPhone();
  await render(RestorePreviewDialog, {
    preview: PREVIEW,
    isRestoring: true,
    usesSafetyCopy: true,
    hourCycle: "h23",
    onRestore: () => undefined,
    onCancel: () => undefined,
  });

  await expect
    .element(page.getByRole("button", { name: "Undoing…" }))
    .toHaveAttribute("aria-busy", "true");
});

describe("the room under long work", () => {
  /** A restore with an offer Android was not asked about yet, and the same restore with none. */
  function restoringWithOffer(): { offering: LongJob; plain: LongJob } {
    const answering = (data: NotificationAccess) => () =>
      Promise.resolve({ status: "ok" as const, data });
    const notify = new NotifyOffer({
      notificationAccess: answering("notAsked"),
      askForNotifications: answering("allowed"),
    });
    notify.follow(Date.now() - LONG_WORK_MS);
    return { offering: { ...RESTORING, notify }, plain: RESTORING };
  }
  const offer = () =>
    page.getByRole("button", { name: "Notify me when it’s done" });

  test("in the status is smaller only while the offer of a notification shows", async () => {
    await onAndroidPhone();
    const { offering, plain } = restoringWithOffer();
    const room = () =>
      getComputedStyle(
        screen.container.querySelector("[data-backup-status]") ?? document.body,
      ).paddingBlockEnd;
    const { screen } = await statusBlock(AT_REST, [
      undefined,
      plain,
      undefined,
    ]);
    const withNone = room();

    await screen.rerender({ jobs: [undefined, offering, undefined] });
    await expect.element(offer()).toBeVisible();
    const offered = room();
    await offer().click();
    await expect.element(offer()).not.toBeInTheDocument();

    expect(parseFloat(offered)).toBeLessThan(parseFloat(withNone));
    expect(room()).toBe(withNone);
  });

  test("in the confirmation is smaller only while the offer of a notification shows", async () => {
    await onAndroidPhone();
    const { offering, plain } = restoringWithOffer();
    const shown = {
      preview: PREVIEW,
      isRestoring: true,
      hourCycle: "h23" as const,
      onRestore: () => undefined,
      onCancel: () => undefined,
    };
    const screen = await render(RestorePreviewDialog, { ...shown, job: plain });
    const work = () =>
      page.getByRole("progressbar").element().closest("[data-long-job]");
    const room = () => getComputedStyle(work() ?? document.body).marginBlockEnd;
    await expect.element(page.getByRole("progressbar")).toBeVisible();
    const withNone = room();

    await screen.rerender({ ...shown, job: offering });
    await expect.element(offer()).toBeVisible();
    const offered = room();
    await offer().click();
    await expect.element(offer()).not.toBeInTheDocument();

    expect(parseFloat(offered)).toBeLessThan(parseFloat(withNone));
    expect(room()).toBe(withNone);
  });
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
