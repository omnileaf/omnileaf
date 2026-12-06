import { CircleCheck } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import NoticeOverSheetHarness from "./NoticeOverSheetHarness.svelte";
import { Notices } from "./notices";

const PHONE = { width: 390, height: 844 };
const PHONES = ["android", "ios"] as const satisfies readonly Platform[];

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(async () => {
  await clearToasts();
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

async function noticeOverSheet(platform: Platform) {
  followCorePlatform(platform);
  const notices = new Notices(undefined, "toasts", false);
  const onDismiss = vi.fn();
  const undone = vi.fn();
  await render(NoticeOverSheetHarness, { notices, platform, onDismiss });
  await expect
    .element(page.getByRole("dialog", { name: "Sample sheet" }))
    .toBeVisible();
  notices.show({
    tone: "plain",
    icon: CircleCheck,
    title: "Details saved",
    action: { label: "Undo", run: undone },
  });
  const notice = page
    .getByRole("listitem")
    .filter({ hasText: "Details saved" });
  await expect.element(notice).toBeVisible();
  await expect
    .poll(() => notice.element().getAnimations({ subtree: true }).length)
    .toBe(0);
  return { notice, onDismiss, undone };
}

function isUncovered(element: Element): boolean {
  const { left, top, width, height } = element.getBoundingClientRect();
  const found = document.elementFromPoint(left + width / 2, top + height / 2);
  return found !== null && element.contains(found);
}

function overlaps(one: Element, other: Element): boolean {
  const a = one.getBoundingClientRect();
  const b = other.getBoundingClientRect();
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

test("draws the notice layer above the sheet layer", () => {
  const style = getComputedStyle(document.documentElement);
  expect(Number(style.getPropertyValue("--z-index-notice"))).toBeGreaterThan(
    Number(style.getPropertyValue("--z-index-dialog")),
  );
});

test.each(PHONES)(
  "draws a notice above an open sheet on %s, where a tap reaches it",
  async (platform) => {
    const { notice } = await noticeOverSheet(platform);

    expect(isUncovered(notice.element())).toBe(true);
  },
);

test.each(PHONES)(
  "keeps a notice clear of the open sheet's Done on %s",
  async (platform) => {
    const { notice } = await noticeOverSheet(platform);
    const done = page
      .getByRole("dialog", { name: "Sample sheet" })
      .getByRole("button", { name: "Done" });

    expect(overlaps(notice.element(), done.element())).toBe(false);
  },
);

test.each(PHONES)(
  "keeps the sheet open when the notice's action is tapped on %s",
  async (platform) => {
    const { notice, onDismiss, undone } = await noticeOverSheet(platform);

    await notice.getByRole("button", { name: "Undo" }).click();

    expect(undone).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
    await expect
      .element(page.getByRole("dialog", { name: "Sample sheet" }))
      .toBeVisible();
  },
);
