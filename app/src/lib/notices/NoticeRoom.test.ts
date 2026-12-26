import { TriangleAlert } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { type Notice, Notices, type UndoOffer } from "./notices";
import NoticeRoomHarness from "./NoticeRoomHarness.svelte";
import {
  DOCKED_BAR_TOAST_ROOM,
  makesToastRoom,
  marksActionRow,
  SHEET_FOOT_TOAST_ROOM,
} from "./toast-room";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const GAP = 16;
/** Rests a one-line notice further above the window's foot than its own height, as the bottom navigation does. */
const DOCKED_PX = 120;

beforeEach(() => {
  document.documentElement.dataset.platform = "android";
});

afterEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  await clearToasts();
  delete document.documentElement.dataset.platform;
  document.documentElement.style.removeProperty(DOCKED_BAR_TOAST_ROOM);
});

function failure(title: string): Notice {
  return { tone: "warning", icon: TriangleAlert, title };
}

async function renderWith(belowPx = 0): Promise<Notices> {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = new Notices(undefined, "toasts", true);
  await render(NoticeRoomHarness, { notices, belowPx });
  return notices;
}

function elementMatching(selector: string): HTMLElement {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`nothing matches ${selector}`);
  }
  return element;
}

function roomHeight(): number {
  return elementMatching("[data-notice-room]").getBoundingClientRect().height;
}

function cardOf(title: string) {
  return page.getByRole("listitem").filter({ hasText: title });
}

function noticeTop(title: string): number {
  const card = cardOf(title).element().firstElementChild;
  return card?.getBoundingClientRect().top ?? Number.NaN;
}

async function restingRoomFor(title: string, belowPx = 0): Promise<number> {
  await expect.element(cardOf(title)).toBeVisible();
  await expect.poll(() => isAtRest(title)).toBe(true);
  await expect
    .poll(
      () =>
        window.innerHeight - belowPx - noticeTop(title) + GAP - roomHeight(),
    )
    .toBeCloseTo(0, 0);
  return roomHeight();
}

function isAtRest(title: string): boolean {
  const toast = cardOf(title).elements()[0];
  return (
    toast instanceof HTMLElement &&
    toast.dataset.mounted === "true" &&
    toast.getAnimations().length === 0
  );
}

function isGone(title: string): boolean {
  return cardOf(title).elements().length === 0;
}

function scrollToTheEnd(): HTMLElement {
  const scroller = elementMatching("[data-testid=scroller]");
  scroller.scrollTop = scroller.scrollHeight;
  return scroller;
}

async function placesUntil(
  scroller: HTMLElement,
  isDone: () => boolean,
): Promise<ReadonlySet<number>> {
  const places = new Set([scroller.scrollTop]);
  while (!isDone()) {
    await new Promise(requestAnimationFrame);
    places.add(scroller.scrollTop);
  }
  return places;
}

function dockABar(heightPx: number): void {
  document.documentElement.style.setProperty(
    DOCKED_BAR_TOAST_ROOM,
    `${String(heightPx)}px`,
  );
}

for (const { order, letsNextIn } of [
  {
    order: "once the first has left the page",
    letsNextIn: (first: string) => expect.poll(() => isGone(first)).toBe(true),
  },
  {
    order: "while the first is still leaving",
    letsNextIn: () => Promise.resolve(),
  },
] as const) {
  test(`keeps a page at its end where it is as the next notice rises ${order}`, async () => {
    const notices = await renderWith();
    dockABar(DOCKED_PX);
    const first = failure("First sample failure");
    const next = failure("Second sample failure");
    notices.waitForExits(() => letsNextIn(first.title));
    notices.show(first);
    notices.show(next);
    const room = await restingRoomFor(first.title);
    const scroller = scrollToTheEnd();
    const end = scroller.scrollTop;

    notices.withdraw(first);
    const places = await placesUntil(
      scroller,
      () => isGone(first.title) && isAtRest(next.title),
    );

    expect([...places]).toEqual([end]);
    expect(await restingRoomFor(next.title)).toBe(room);
  });
}

const SAMPLE_OFFER: UndoOffer = {
  title: "Sample change",
  undo: () => undefined,
};

for (const { how, queue, callOff } of [
  {
    how: "withdrawn",
    queue: (notices: Notices, next: Notice) => {
      notices.show(next);
    },
    callOff: (notices: Notices, next: Notice) => {
      notices.withdraw(next);
    },
  },
  {
    how: "cleared for screenshot mode",
    queue: (notices: Notices, next: Notice) => {
      notices.show(next);
    },
    callOff: (notices: Notices) => {
      notices.clearForScreenshotMode();
    },
  },
]) {
  test(`gives the room up when the notice that was to follow is ${how}`, async () => {
    const notices = await renderWith();
    const exit = Promise.withResolvers<undefined>();
    notices.waitForExits(() => exit.promise);
    const first = failure("First sample failure");
    const next = failure("Second sample failure");
    notices.show(first);
    const room = await restingRoomFor(first.title);
    notices.withdraw(first);
    queue(notices, next);
    await expect.poll(() => isGone(first.title)).toBe(true);
    expect(roomHeight()).toBe(room);

    callOff(notices, next);

    await expect.poll(() => roomHeight()).toBe(0);
    expect(notices.snackbarRoom.current).toBe(0);
    exit.resolve(undefined);
  });
}

test("keeps the room for an offer that waits to follow, and gives it up once the offer is taken up", async () => {
  const notices = await renderWith();
  const exit = Promise.withResolvers<undefined>();
  notices.waitForExits(() => exit.promise);
  const first = failure("First sample failure");
  notices.show(first);
  const room = await restingRoomFor(first.title);
  notices.withdraw(first);
  notices.offerUndo(SAMPLE_OFFER);
  await expect.poll(() => isGone(first.title)).toBe(true);
  notices.undo();
  expect(roomHeight()).toBe(room);
  exit.resolve(undefined);
  await restingRoomFor(SAMPLE_OFFER.title);

  notices.undo();

  await expect.poll(() => roomHeight()).toBe(0);
  expect(notices.snackbarRoom.current).toBe(0);
});

for (const { what, raises } of [
  { what: "a bar", raises: makesToastRoom(SHEET_FOOT_TOAST_ROOM) },
  { what: "a sheet's buttons", raises: marksActionRow },
] as const) {
  test(`follows a notice at rest that ${what} moves up and lets down again`, async () => {
    const notices = await renderWith();
    dockABar(DOCKED_PX);
    notices.show(failure("First sample failure"));
    const room = await restingRoomFor("First sample failure");
    const foot = document.createElement("div");
    foot.style.cssText = `position: fixed; inset: auto 0 0; height: ${String(2 * DOCKED_PX)}px`;
    document.body.append(foot);

    const letDown = raises(foot);

    expect(await restingRoomFor("First sample failure")).toBe(room + DOCKED_PX);

    foot.remove();
    letDown?.();

    expect(await restingRoomFor("First sample failure")).toBe(room);
  });
}

test("keeps the room of a bar resting between two pixels in whole pixels", () => {
  const bar = document.createElement("div");
  bar.style.cssText = "position: fixed; inset: auto 0 0.25px; height: 64px";
  document.body.append(bar);

  const stop = makesToastRoom(DOCKED_BAR_TOAST_ROOM)(bar);

  expect(
    document.documentElement.style.getPropertyValue(DOCKED_BAR_TOAST_ROOM),
  ).toBe("64px");

  bar.remove();
  stop?.();
});

test("counts only what the notice covers of a list that ends above the window's foot", async () => {
  const notices = await renderWith(40);
  notices.show(failure("First sample failure"));

  expect(await restingRoomFor("First sample failure", 40)).toBeGreaterThan(GAP);
});

test("takes no space in the page itself, so nothing in it moves", async () => {
  const notices = await renderWith();
  notices.show(failure("First sample failure"));
  await restingRoomFor("First sample failure");

  const spacer = elementMatching("[data-notice-room]").parentElement;
  expect(spacer?.getBoundingClientRect().height).toBe(0);
});

test("lets go of the page when the window grows past a phone's width, and keeps the room again once it is back", async () => {
  const notices = await renderWith();
  notices.show(failure("First sample failure"));
  await restingRoomFor("First sample failure");
  const scroller = elementMatching("[data-testid=scroller]");

  await page.viewport(TABLET.width, TABLET.height);
  await expect
    .poll(() => document.querySelector("[data-notice-room]"))
    .toBeNull();
  expect(scroller.style.scrollPaddingBlockEnd).toBe("");

  await page.viewport(PHONE.width, PHONE.height);
  await expect
    .poll(() => document.querySelector("[data-notice-room]"))
    .not.toBeNull();
  await restingRoomFor("First sample failure");
});

test("keeps no room for a notice closed while the window was wide", async () => {
  const notices = await renderWith();
  const closed = failure("First sample failure");
  notices.show(closed);
  await restingRoomFor(closed.title);

  await page.viewport(TABLET.width, TABLET.height);
  await expect
    .poll(() => document.querySelector("[data-notice-room]"))
    .toBeNull();
  notices.withdraw(closed);
  await expect.poll(() => isGone(closed.title)).toBe(true);
  await page.viewport(PHONE.width, PHONE.height);
  await expect
    .poll(() => document.querySelector("[data-notice-room]"))
    .not.toBeNull();

  expect(notices.snackbarRoom.current).toBe(0);
  expect(roomHeight()).toBe(0);
});

function scrollsBy(): number {
  const scroller = elementMatching("[data-testid=scroller]");
  return scroller.scrollHeight - scroller.clientHeight;
}

test("makes no room in a stretched page whose rows all end above the notice, and none is missed once a row reaches it", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = new Notices(undefined, "toasts", true);
  const { rerender } = await render(NoticeRoomHarness, { notices, rows: 3 });
  const title = "First sample failure";
  notices.show(failure(title));
  await expect.element(cardOf(title)).toBeVisible();
  await expect.poll(() => isAtRest(title)).toBe(true);
  expect(scrollsBy()).toBe(0);

  await rerender({ rows: 8 });
  await restingRoomFor(title);
  scrollToTheEnd();
  const last = page.getByRole("button", { name: "Sample row 8" }).element();
  expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    noticeTop(title) - GAP,
  );

  await rerender({ rows: 3 });
  await expect.poll(scrollsBy).toBe(0);
});
