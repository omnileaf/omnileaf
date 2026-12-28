import { CircleCheck } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import NoticeOverConfirmHarness from "./NoticeOverConfirmHarness.svelte";
import NoticeOverSheetHarness from "./NoticeOverSheetHarness.svelte";
import { Notices } from "./notices";
import RestingRowHarness from "./RestingRowHarness.svelte";
import { isModalOverNotices, restingBoxOf } from "./toast-room";

const PHONE = { width: 390, height: 844 };
const PHONES = ["android", "ios"] as const satisfies readonly Platform[];
const EDGE_INSET_PX = 2;
const CORNER_INSET_PX = 1;
const LEAST_GLASS_FILL = 0.8;

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(async () => {
  await clearToasts();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.textSize;
  document.body.replaceChildren();
});

const TWO_LINE_BODY = "Sample words on a second line under the title.";
const THREE_LINE_NAMES = "Sample Comics, Sample Manga and Sample Library";
const THREE_LINE_DETAIL = "Their files stay where they are.";
const NARROW_PHONE = { width: 360, height: 780 };

async function noticeOverSheet(
  platform: Platform,
  isMenuOpen = false,
  form:
    | "oneLine"
    | "body"
    | "bodyAndAction"
    | "undoWithBody"
    | "undoWithDetail" = "oneLine",
) {
  followCorePlatform(platform);
  const notices = new Notices(undefined, "toasts", false);
  const onDismiss = vi.fn();
  const undone = vi.fn();
  await render(NoticeOverSheetHarness, {
    notices,
    platform,
    isMenuOpen,
    onDismiss,
  });
  await expect
    .element(page.getByRole("dialog", { name: "Sample sheet" }))
    .toBeVisible();
  if (form === "undoWithDetail") {
    notices.offerUndo({
      title: "Details saved",
      body: THREE_LINE_NAMES,
      detail: THREE_LINE_DETAIL,
      undo: undone,
    });
  } else if (form === "undoWithBody") {
    notices.offerUndo({
      title: "Details saved",
      body: TWO_LINE_BODY,
      undo: undone,
    });
  } else {
    notices.show({
      tone: "plain",
      icon: CircleCheck,
      title: "Details saved",
      ...(form === "oneLine" ? {} : { body: TWO_LINE_BODY }),
      ...(form === "body" ? {} : { action: { label: "Undo", run: undone } }),
    });
  }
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
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const middleX = (left + right) / 2;
  const middleY = (top + bottom) / 2;
  const points = [
    [middleX, middleY],
    [middleX, top + EDGE_INSET_PX],
    [middleX, bottom - EDGE_INSET_PX],
    [left + EDGE_INSET_PX, middleY],
    [right - EDGE_INSET_PX, middleY],
    [left + CORNER_INSET_PX, top + CORNER_INSET_PX],
    [right - CORNER_INSET_PX, top + CORNER_INSET_PX],
    [left + CORNER_INSET_PX, bottom - CORNER_INSET_PX],
    [right - CORNER_INSET_PX, bottom - CORNER_INSET_PX],
  ] as const;
  return points.every(([x, y]) => {
    const found = document.elementFromPoint(x, y);
    return (
      found !== null && (element.contains(found) || found.contains(element))
    );
  });
}

function overlaps(one: Element, other: Element): boolean {
  const a = one.getBoundingClientRect();
  const b = other.getBoundingClientRect();
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

function cutsOffBackdrop(element: Element): boolean {
  const style = getComputedStyle(element);
  return (
    style.filter !== "none" ||
    Number(style.opacity) < 1 ||
    style.maskImage !== "none" ||
    style.clipPath !== "none" ||
    style.mixBlendMode !== "normal" ||
    /filter|opacity|mask|clip-path/u.test(style.willChange)
  );
}

function alphaOf(colour: string): number {
  const alpha = /rgba\([^)]*,\s*([\d.]+)\)/u.exec(colour)?.[1];
  return alpha === undefined ? 1 : Number(alpha);
}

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

for (const form of ["body", "bodyAndAction", "undoWithBody"] as const) {
  test.each(PHONES)(
    `keeps a two-line notice (${form}) above an open sheet and clear of its Done on %s`,
    async (platform) => {
      const { notice } = await noticeOverSheet(platform, false, form);
      const done = page
        .getByRole("dialog", { name: "Sample sheet" })
        .getByRole("button", { name: "Done" });

      await expect
        .element(notice.getByText(TWO_LINE_BODY, { exact: true }))
        .toBeVisible();
      expect(isUncovered(notice.element())).toBe(true);
      expect(overlaps(notice.element(), done.element())).toBe(false);
    },
  );
}

const SLOWED = 0.05;
const MOST_FRAMES = 2000;

function slowDown(element: Element): void {
  for (const motion of element.getAnimations()) {
    motion.playbackRate = SLOWED;
  }
}

function finishMotion(element: Element): void {
  for (const motion of element.getAnimations()) {
    motion.finish();
  }
}

function noticesColumn(): Element {
  const toaster = document.querySelector("[data-sonner-toaster]");
  if (toaster === null) {
    throw new Error("no notices column");
  }
  return toaster;
}

test.each([
  { isFull: true, place: "has a notice wait under a sheet" },
  { isFull: false, place: "sets a notice over the empty part of a sheet" },
])("$place with no room above it on android", async ({ isFull }) => {
  followCorePlatform("android");
  const notices = new Notices(undefined, "toasts", false);
  const screen = await render(NoticeOverSheetHarness, {
    notices,
    platform: "android",
    isFull,
    onDismiss: vi.fn(),
  });
  notices.show({ tone: "plain", icon: CircleCheck, title: "Details saved" });
  await expect
    .element(page.getByRole("listitem").filter({ hasText: "Details saved" }))
    .toBeVisible();

  await expect.poll(isModalOverNotices).toBe(isFull);

  await screen.rerender({ isOpen: false });
  await expect.poll(isModalOverNotices).toBe(false);
});

test("keeps the notices above where the sheet's Done comes to rest while the sheet is still sliding in on android", async () => {
  followCorePlatform("android");
  const notices = new Notices(undefined, "toasts", false);
  await render(NoticeOverSheetHarness, {
    notices,
    platform: "android",
    onDismiss: vi.fn(),
  });
  const sheet = page.getByRole("dialog", { name: "Sample sheet" });
  await expect.element(sheet).toBeInTheDocument();
  expect(sheet.element().getAnimations().length).toBeGreaterThan(0);
  slowDown(sheet.element());
  notices.show({ tone: "plain", icon: CircleCheck, title: "Details saved" });
  await expect
    .element(page.getByRole("listitem").filter({ hasText: "Details saved" }))
    .toBeInTheDocument();
  const columnEndWhileSliding = noticesColumn().getBoundingClientRect().bottom;
  const wasSliding = sheet.element().getAnimations().length > 0;
  finishMotion(sheet.element());
  const done = sheet.getByRole("button", { name: "Done" }).element();

  expect(wasSliding).toBe(true);
  expect(columnEndWhileSliding).toBeLessThanOrEqual(
    done.getBoundingClientRect().top,
  );
});

test("keeps a notice clear of Done from the first frame Done shows as a closed sheet opens on android", async () => {
  followCorePlatform("android");
  const notices = new Notices(undefined, "toasts", false);
  const screen = await render(NoticeOverSheetHarness, {
    notices,
    platform: "android",
    isOpen: false,
    onDismiss: vi.fn(),
  });
  notices.show({ tone: "warning", icon: CircleCheck, title: "Details saved" });
  const notice = page
    .getByRole("listitem")
    .filter({ hasText: "Details saved" });
  await expect.element(notice).toBeVisible();
  await expect
    .poll(() => notice.element().getAnimations({ subtree: true }).length)
    .toBe(0);

  await screen.rerender({ isOpen: true });
  const sheet = page.getByRole("dialog", { name: "Sample sheet" });
  await expect.element(sheet).toBeInTheDocument();
  const done = sheet.getByRole("button", { name: "Done" }).element();
  const framesWithDoneShown: boolean[] = [];
  let hasMoved = false;
  for (let frame = 0; frame < MOST_FRAMES; frame++) {
    const motions = sheet.element().getAnimations();
    if (motions.length > 0) {
      hasMoved = true;
      slowDown(sheet.element());
    } else if (hasMoved) {
      break;
    }
    await new Promise(requestAnimationFrame);
    if (done.getBoundingClientRect().top < window.innerHeight) {
      framesWithDoneShown.push(overlaps(notice.element(), done));
    }
  }

  expect(hasMoved).toBe(true);
  expect(framesWithDoneShown.length).toBeGreaterThan(0);
  expect(framesWithDoneShown.every((overlapped) => !overlapped)).toBe(true);
  expect(overlaps(notice.element(), done)).toBe(false);
});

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

test.each(PHONES)(
  "draws a menu opened in a sheet above a notice on %s",
  async (platform) => {
    const { notice } = await noticeOverSheet(platform, true);
    const menu = page.getByRole("menu", { name: "Order" });
    await expect.element(menu).toBeVisible();
    await expect
      .poll(() => menu.element().getAnimations({ subtree: true }).length)
      .toBe(0);

    expect(overlaps(menu.element(), notice.element())).toBe(true);
    for (const item of menu.getByRole("menuitem").elements()) {
      expect(isUncovered(item), item.textContent).toBe(true);
    }
  },
);

test("sets the iPhone notice's glass over an open sheet: a blur, a fill and no ancestor that cuts off the backdrop", async () => {
  const { notice } = await noticeOverSheet("ios");
  const card = notice.element().querySelector("[class*='backdrop-blur']");
  if (card === null) {
    throw new Error("the notice has no glass card");
  }
  const style = getComputedStyle(card);

  expect(style.backdropFilter).toMatch(/blur\(\d+px\)/u);
  expect(alphaOf(style.backgroundColor)).toBeGreaterThanOrEqual(
    LEAST_GLASS_FILL,
  );
  const cutting: string[] = [];
  for (let up = card.parentElement; up !== null; up = up.parentElement) {
    if (cutsOffBackdrop(up)) {
      cutting.push(up.tagName);
    }
  }
  expect(cutting).toEqual([]);
});

test.each(["android", "linux"] as const)(
  "keeps a scrolling confirmation's confirm button clear of a notice on %s",
  async (platform) => {
    followCorePlatform(platform);
    const notices = new Notices(undefined, "toasts", false);
    await render(NoticeOverConfirmHarness, { notices, platform });
    notices.show({
      tone: "warning",
      icon: CircleCheck,
      title: "Couldn’t delete Sample. Try again.",
      body: "Sample words that run over several lines, so the notice stands as tall as the buttons under it.",
    });
    const notice = page
      .getByRole("listitem")
      .filter({ hasText: "Couldn’t delete Sample" });
    await expect.element(notice).toBeVisible();
    const confirm = page.getByRole("button", { name: "Delete", exact: true });
    const scrolls = [...document.querySelectorAll("*")].some(
      (element) =>
        getComputedStyle(element).overflowY === "auto" &&
        element.scrollHeight > element.clientHeight + 1,
    );
    expect(scrolls).toBe(true);

    confirm.element().scrollIntoView({ block: "nearest" });

    await expect.poll(() => isUncovered(confirm.element())).toBe(true);
    await expect
      .poll(() => notice.element().getAnimations({ subtree: true }).length)
      .toBe(0);
    expect(isUncovered(confirm.element())).toBe(true);
    expect(isUncovered(notice.element())).toBe(true);
  },
);

const LOOKS = [
  { platform: "android", width: 390, height: 844 },
  { platform: "android", width: 1024, height: 1366 },
  { platform: "ios", width: 390, height: 844 },
  { platform: "ios", width: 1024, height: 1366 },
  { platform: "linux", width: 1280, height: 800 },
  { platform: "linux", width: 700, height: 800 },
] as const satisfies readonly {
  platform: Platform;
  width: number;
  height: number;
}[];

for (const kind of ["sheet", "dialog"] as const) {
  for (const { platform, width, height } of LOOKS) {
    test(`measures a ${kind}'s action row by its own box once it rests, on ${platform} at ${String(width)} wide`, async () => {
      await page.viewport(width, height);
      followCorePlatform(platform);
      await render(RestingRowHarness, { kind });
      const row = document.querySelector("[data-action-row]");
      if (!(row instanceof HTMLElement)) {
        throw new Error(`the ${kind} marked no action row`);
      }
      const overlay = row.closest("[role=dialog], [role=alertdialog]");
      await expect
        .poll(
          () =>
            overlay
              ?.getAnimations({ subtree: true })
              .filter(({ timeline }) => timeline === document.timeline)
              .length ?? 0,
        )
        .toBe(0);

      expect(restingBoxOf(row).toJSON()).toEqual(
        row.getBoundingClientRect().toJSON(),
      );
    });
  }
}

for (const { name, setUp } of [
  {
    name: "360 px wide",
    setUp: () => page.viewport(NARROW_PHONE.width, NARROW_PHONE.height),
  },
  {
    name: "at the largest text",
    setUp: () => {
      document.documentElement.dataset.textSize = "largest";
      return Promise.resolve();
    },
  },
]) {
  test(`keeps a three-line notice with Undo under its words above an open sheet and clear of its Done on android, ${name}`, async () => {
    await setUp();
    const { notice } = await noticeOverSheet(
      "android",
      false,
      "undoWithDetail",
    );
    const done = page
      .getByRole("dialog", { name: "Sample sheet" })
      .getByRole("button", { name: "Done" });
    const detail = notice.getByText(THREE_LINE_DETAIL, { exact: true });
    await expect.element(detail).toBeVisible();

    const undo = notice.getByRole("button", { name: "Undo" }).element();

    expect(undo.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      detail.element().getBoundingClientRect().bottom,
    );
    expect(undo.getAttribute("aria-keyshortcuts")).not.toBeNull();
    expect(isUncovered(notice.element())).toBe(true);
    expect(overlaps(notice.element(), done.element())).toBe(false);
  });
}
