import { TriangleAlert } from "@lucide/svelte";
import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import {
  noticeSurfaceOn,
  Notices,
  UNDO_WINDOW_MS,
} from "#lib/notices/notices.ts";

import { NEW_UNDO_RULES } from "#lib/notices/undo-setting.svelte.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import "../../app.css";

import ScreenshotModeNoticeHarness from "./ScreenshotModeNoticeHarness.svelte";

const CATEGORY_WARNING = {
  tone: "warning",
  icon: TriangleAlert,
  title: "Sample Category Letters is unavailable",
} as const;

const BOOK_WARNING = {
  ...CATEGORY_WARNING,
  title: "Sample Book Lighthouse is unavailable",
};

const SAFE_WARNING = {
  ...CATEGORY_WARNING,
  title: "Category 81 is unavailable",
};

afterEach(clearToasts);

test.each(["linux", "windows", "android"] as const)(
  "%s dismisses existing notices as soon as Screenshot mode turns on",
  async (platform) => {
    const screenshotMode = screenshotModeTurned("off");
    const notices = new Notices(
      undefined,
      noticeSurfaceOn(platform),
      platform === "android",
    );
    await render(ScreenshotModeNoticeHarness, {
      notices,
      platform,
      screenshotMode,
    });
    notices.show(CATEGORY_WARNING);
    notices.show(BOOK_WARNING);
    const category = page.getByText(CATEGORY_WARNING.title);
    const book = page.getByText(BOOK_WARNING.title);
    await expect.element(category).toBeVisible();

    flushSync(() => {
      screenshotMode.toggle();
    });

    expect(category.query()).toBeNull();
    expect(book.query()).toBeNull();
    await expect.element(page.getByText("Screenshot mode is on")).toBeVisible();
  },
);

test("brings a warning that waited on Android back once Screenshot mode turns off", async () => {
  const screenshotMode = screenshotModeTurned("off");
  const notices = new Notices(undefined, noticeSurfaceOn("android"), true);
  await render(ScreenshotModeNoticeHarness, {
    notices,
    platform: "android",
    screenshotMode,
  });
  notices.show(CATEGORY_WARNING);
  notices.show(BOOK_WARNING);
  screenshotMode.toggle();
  await expect.element(page.getByText("Screenshot mode is on")).toBeVisible();

  screenshotMode.toggle();

  await expect.element(page.getByText(BOOK_WARNING.title)).toBeVisible();
});

test("keeps new notices when another Screenshot mode option changes", async () => {
  const screenshotMode = screenshotModeTurned("off");
  const notices = new Notices();
  await render(ScreenshotModeNoticeHarness, {
    notices,
    platform: "linux",
    screenshotMode,
  });
  screenshotMode.toggle();
  await expect.element(page.getByText("Screenshot mode is on")).toBeVisible();
  notices.show(SAFE_WARNING);
  const safe = page.getByText(SAFE_WARNING.title);
  await expect.element(safe).toBeVisible();

  flushSync(() => {
    screenshotMode.choose({ option: "showLabel", isChosen: false });
  });

  await expect.element(safe).toBeVisible();
});

const PRIVATE_UNDO = "Sample Category Letters removed";
const PRIVATE_UNDO_BODY = "Its files stay in Sample Home Archive.";

async function pendingUndo(
  platform: "linux" | "windows" | "android" = "linux",
  screenReader?: () => Promise<boolean>,
) {
  const screenshotMode = screenshotModeTurned("off");
  const notices = new Notices(
    () => NEW_UNDO_RULES,
    noticeSurfaceOn(platform),
    platform === "android",
    screenReader,
  );
  const undo = vi.fn();
  const commit = vi.fn();
  const offer = { title: PRIVATE_UNDO, body: PRIVATE_UNDO_BODY, undo, commit };
  await render(ScreenshotModeNoticeHarness, {
    notices,
    platform,
    screenshotMode,
  });
  flushSync(() => {
    notices.offerUndo(offer);
  });

  return {
    notices,
    offer,
    undo,
    commit,
    enableMode: () => {
      flushSync(() => {
        screenshotMode.toggle();
      });
    },
  };
}

async function undoUnderScreenshotMode(
  platform: "linux" | "windows" | "android",
) {
  const { notices, offer, undo, commit, enableMode } =
    await pendingUndo(platform);
  await expect
    .element(page.getByText(PRIVATE_UNDO, { exact: true }))
    .toBeVisible();

  enableMode();

  expect(document.body.textContent).not.toContain(PRIVATE_UNDO);
  expect(document.body.textContent).not.toContain(PRIVATE_UNDO_BODY);
  expect(notices.undoOffer).toBe(offer);
  await expect
    .element(page.getByText("Undo is available", { exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(undo).toHaveBeenCalledOnce();
  expect(commit).not.toHaveBeenCalled();
}

test.each(["linux", "windows"] as const)(
  "%s hides private Undo text and still lets the person undo",
  async (platform) => {
    await undoUnderScreenshotMode(platform);
  },
);

test("android hides private Undo text, still lets the person undo, then lets in the notice that waited", async () => {
  await undoUnderScreenshotMode("android");

  await expect.element(page.getByText("Screenshot mode is on")).toBeVisible();
});

test("commits at the original Undo deadline after Screenshot mode turns on", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { notices, offer, undo, commit, enableMode } = await pendingUndo();
  const halfway = UNDO_WINDOW_MS / 2;
  vi.advanceTimersByTime(halfway);

  enableMode();
  await Promise.resolve();

  expect(commit).not.toHaveBeenCalled();
  expect(notices.undoOffer).toBe(offer);
  vi.advanceTimersByTime(halfway);
  await Promise.resolve();
  expect(commit).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  expect(commit).toHaveBeenCalledOnce();
  expect(undo).not.toHaveBeenCalled();
});

test("keeps keyboard Undo available if a screen reader is reported after activation", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const screenReader = Promise.withResolvers<boolean>();
  const { notices, offer, undo, commit, enableMode } = await pendingUndo(
    "linux",
    () => screenReader.promise,
  );

  enableMode();
  screenReader.resolve(true);
  await Promise.resolve();
  vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
  await Promise.resolve();

  expect(notices.undoOffer).toBe(offer);
  window.dispatchEvent(
    new KeyboardEvent("keydown", { code: "KeyZ", key: "z", ctrlKey: true }),
  );
  expect(undo).toHaveBeenCalledOnce();
  expect(commit).not.toHaveBeenCalled();
});

test("leaves an elapsed Undo offer settled if Screenshot mode turns on during its exit", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { notices, undo, commit, enableMode } = await pendingUndo();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  enableMode();
  await Promise.resolve();

  expect(notices.undoOffer).toBeUndefined();
  expect(commit).toHaveBeenCalledOnce();
  expect(undo).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain(PRIVATE_UNDO);
  expect(document.body.textContent).not.toContain(PRIVATE_UNDO_BODY);
});

test("android hides the words of an Undo offer that waited out Screenshot mode turning on, and still lets the person undo it", async () => {
  const { notices, enableMode } = await pendingUndo("android");
  const undo = vi.fn();
  notices.offerUndo({ title: `${PRIVATE_UNDO} again`, undo });

  enableMode();

  const waited = page.getByText("Undo is available", { exact: true });
  await expect.element(waited).toBeVisible();
  expect(document.body.textContent).not.toContain(PRIVATE_UNDO);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(undo).toHaveBeenCalledOnce();
  await expect.element(page.getByText("Screenshot mode is on")).toBeVisible();
});
