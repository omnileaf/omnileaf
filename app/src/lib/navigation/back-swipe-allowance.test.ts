import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";

import { BackSwipeAllowance } from "./back-swipe-allowance.ts";

type Answer = "taken" | "refused";

class SlowPhone {
  readonly asked: unknown[] = [];
  readonly #unanswered: ((answer: Answer) => void)[] = [];

  constructor() {
    mockIPC(async (_command, args) => {
      this.asked.push((args as { edge: unknown }).edge);
      const { promise, resolve } = Promise.withResolvers<Answer>();
      this.#unanswered.push(resolve);
      if ((await promise) === "refused") {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a refused command rejects with a plain object
        throw { code: "internal", message: "the phone refused the call" };
      }
      return null;
    });
  }

  async answers(answer: Answer): Promise<void> {
    this.#unanswered.shift()?.(answer);
    await new Promise((heard) => {
      setTimeout(heard);
    });
  }

  async answersAll(): Promise<void> {
    while (this.#unanswered.length > 0) {
      await this.answers("taken");
    }
  }
}

let phone: SlowPhone;

beforeEach(() => {
  phone = new SlowPhone();
});

afterEach(async () => {
  await phone.answersAll();
  clearMocks();
});

function markedEdge(): string | undefined {
  return document.documentElement.dataset.backSwipe;
}

test("marks the edge only once the phone has taken it", async () => {
  new BackSwipeAllowance().allow("left");
  expect(phone.asked).toEqual(["left"]);
  expect(markedEdge()).toBeUndefined();

  await phone.answers("taken");

  expect(markedEdge()).toBe("left");
});

test("takes the mark off as soon as a screen without a way back asks", async () => {
  const allowance = new BackSwipeAllowance();
  allowance.allow("left");
  await phone.answers("taken");

  allowance.allow(null);

  expect(markedEdge()).toBeUndefined();
  await phone.answers("taken");
  expect(markedEdge()).toBeUndefined();
});

test("leaves the edge unmarked while only the last screen's call is answered", async () => {
  const allowance = new BackSwipeAllowance();
  allowance.allow("right");
  allowance.allow("left");

  await phone.answers("taken");

  expect(phone.asked).toEqual(["right", "left"]);
  expect(markedEdge()).toBeUndefined();
  await phone.answers("taken");
  expect(markedEdge()).toBe("left");
});

test("marks nothing when the phone refuses the call", async () => {
  new BackSwipeAllowance().allow("left");

  await phone.answers("refused");

  expect(markedEdge()).toBeUndefined();
});

test("takes the mark off once the screen lets the swipe go", async () => {
  const allowance = new BackSwipeAllowance();
  allowance.allow("left");
  await phone.answers("taken");

  allowance.withdraw();

  expect(markedEdge()).toBeUndefined();
});
