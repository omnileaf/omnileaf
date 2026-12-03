import { TriangleAlert } from "@lucide/svelte";
import { flushSync } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { noticeSurfaceOn, Notices } from "#lib/notices/notices.ts";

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
