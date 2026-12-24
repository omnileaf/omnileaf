import { TriangleAlert } from "@lucide/svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { type Notice, Notices } from "./notices";
import NoticeRoomHarness from "./NoticeRoomHarness.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const GAP = 16;

beforeEach(() => {
  document.documentElement.dataset.platform = "android";
});

afterEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  await clearToasts();
  delete document.documentElement.dataset.platform;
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
  await expect
    .poll(() => {
      const toast = cardOf(title).element();
      return (
        toast.getAttribute("data-mounted") === "true" &&
        toast.getAnimations().length === 0
      );
    })
    .toBe(true);
  await expect
    .poll(
      () =>
        window.innerHeight - belowPx - noticeTop(title) + GAP - roomHeight(),
    )
    .toBeCloseTo(0, 0);
  return roomHeight();
}

async function lowestRoomUntil(isDone: () => boolean): Promise<number> {
  let lowest = roomHeight();
  while (!isDone()) {
    await new Promise(requestAnimationFrame);
    lowest = Math.min(lowest, roomHeight());
  }
  return lowest;
}

test("keeps the room while one notice makes way for the next", async () => {
  const notices = await renderWith();
  const first = failure("First sample failure");
  notices.show(first);
  notices.show(failure("Second sample failure"));
  const room = await restingRoomFor(first.title);

  notices.withdraw(first);
  const lowest = await lowestRoomUntil(
    () =>
      cardOf("Second sample failure").elements().length > 0 &&
      cardOf(first.title).elements().length === 0,
  );

  expect(lowest).toBe(room);
  expect(await restingRoomFor("Second sample failure")).toBe(room);
});

test("gives the room up when the notice that was to follow is withdrawn", async () => {
  const notices = await renderWith();
  const first = failure("First sample failure");
  const next = failure("Second sample failure");
  notices.show(first);
  notices.show(next);
  await restingRoomFor(first.title);

  notices.withdraw(first);
  notices.withdraw(next);

  await expect.poll(() => roomHeight()).toBe(0);
  expect(notices.snackbarRoom.current).toBe(0);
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
