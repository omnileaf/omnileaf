import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { NotificationAccess } from "#lib/ipc/bindings.ts";

import { NotifyOffer } from "./notify-offer.svelte.ts";
import NotifyWhenDone from "./NotifyWhenDone.svelte";

const NOW = new Date(2026, 11, 20, 14, 2).getTime();
const NAME = "Notify me when it’s done";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

const answering = (access: NotificationAccess) =>
  vi.fn(() => Promise.resolve({ status: "ok" as const, data: access }));

async function offered(
  before: NotificationAccess,
  answered: NotificationAccess = before,
) {
  const askForNotifications = answering(answered);
  const offer = new NotifyOffer({
    notificationAccess: answering(before),
    askForNotifications,
  });
  await render(NotifyWhenDone, { offer });
  return { offer, askForNotifications };
}

const buttons = (): number =>
  page.getByRole("button", { name: NAME }).elements().length;

async function pass(ms: number): Promise<number> {
  await vi.advanceTimersByTimeAsync(ms);
  return buttons();
}

test("offers a notification once work has run five seconds, and no longer than it runs", async () => {
  const { offer } = await offered("notAsked");

  const stop = offer.follow(NOW);
  const shown = [await pass(4_999), await pass(1)];
  stop();

  expect([...shown, await pass(0)]).toEqual([0, 1, 0]);
});

test("offers nothing for work that ended before five seconds were up", async () => {
  const { offer } = await offered("notAsked");

  const stop = offer.follow(NOW);
  await pass(4_999);
  stop();

  expect(await pass(60_000)).toBe(0);
});

test("counts the time work ran before its page was opened", async () => {
  const { offer } = await offered("notAsked");

  offer.follow(NOW - 4_000);

  expect([await pass(999), await pass(1)]).toEqual([0, 1]);
});

test.each(["allowed", "notAllowed"] as const)(
  "never offers one when Android's answer is already %s",
  async (access) => {
    const { offer } = await offered(access);

    offer.follow(NOW);

    expect(await pass(60_000)).toBe(0);
  },
);

test.each([
  ["allowed", 0],
  ["notAllowed", 0],
  ["notAsked", 1],
] as const)(
  "asks Android only when pressed, and after the answer %s is there %i times",
  async (answered, left) => {
    const { offer, askForNotifications } = await offered("notAsked", answered);
    offer.follow(NOW);
    await pass(5_000);
    const askedBefore = askForNotifications.mock.calls.length;

    await page.getByRole("button", { name: NAME }).click();

    expect([
      askedBefore,
      await pass(0),
      askForNotifications.mock.calls.length,
    ]).toEqual([0, left, 1]);
  },
);

test("asks once however often it is pressed while Android's question is open", async () => {
  const { offer, askForNotifications } = await offered("notAsked");
  askForNotifications.mockReturnValue(new Promise(() => undefined));
  offer.follow(NOW);
  await pass(5_000);

  await page.getByRole("button", { name: NAME }).click();
  await page.getByRole("button", { name: NAME }).click();

  expect(askForNotifications).toHaveBeenCalledOnce();
});
