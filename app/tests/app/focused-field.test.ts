import { runInNewContext } from "node:vm";

import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { typeInFocusedField } from "./focused-field.ts";
import { ELEMENT_TIMEOUT_MS, Session } from "./webdriver.ts";

const FIELD = "[role=dialog] input";
const TEXT = "sample text";
const SCREEN_HEIGHT = 640;
const HEIGHT_ABOVE_KEYBOARD = 434;

interface Keyboard {
  readonly focusedAfterMs?: number;
  readonly shownAfterMs: number;
  readonly pageMadeRoomAfterMs: number;
}

/** A phone's page with just enough of a browser for the scripts, since these tests run in Node, which keeps when its field was typed in. */
function openPage(keyboard: Keyboard) {
  const { focusedAfterMs = 0, shownAfterMs, pageMadeRoomAfterMs } = keyboard;
  const openedAt = Date.now();
  const hasPassed = (ms: number) => Date.now() - openedAt >= ms;
  const typed: { text: string; afterMs: number }[] = [];
  class Field extends EventTarget {
    #value = "";
    get value(): string {
      return this.#value;
    }
    set value(text: string) {
      this.#value = text;
    }
  }
  const field = new Field();
  field.addEventListener("input", () => {
    typed.push({ text: field.value, afterMs: Date.now() - openedAt });
  });
  const context = {
    Event,
    HTMLInputElement: Field,
    screen: { height: SCREEN_HEIGHT },
    get innerHeight() {
      return hasPassed(pageMadeRoomAfterMs)
        ? HEIGHT_ABOVE_KEYBOARD
        : SCREEN_HEIGHT;
    },
    document: {
      querySelector: (selector: string) => (selector === FIELD ? field : null),
      get activeElement() {
        return hasPassed(focusedAfterMs) ? field : null;
      },
      documentElement: {
        hasAttribute: (name: string) =>
          name === "data-keyboard-shown" && hasPassed(shownAfterMs),
      },
    },
  };
  const session = Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string) => {
      const answer: unknown = runInNewContext(
        `(() => { ${script} })()`,
        context,
      );
      return Promise.resolve(answer);
    },
    page: () => Promise.resolve({ url: "", title: "", text: "" }),
  });
  return { session, typed };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test.each<[string, Keyboard]>([
  [
    "the page has made room for the keyboard",
    { shownAfterMs: 1000, pageMadeRoomAfterMs: 3000 },
  ],
  ["the keyboard is up", { shownAfterMs: 3000, pageMadeRoomAfterMs: 1000 }],
  [
    "the field has the focus",
    { focusedAfterMs: 3000, shownAfterMs: 0, pageMadeRoomAfterMs: 0 },
  ],
])("types only once %s, as a person does", async (_, keyboard) => {
  const { session, typed } = openPage(keyboard);

  const typing = typeInFocusedField(session, FIELD, TEXT);
  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS);
  await typing;

  expect(typed.map(({ text }) => text)).toEqual([TEXT]);
  expect(typed[0]?.afterMs).toBeGreaterThanOrEqual(3000);
});

test("says that the keyboard never came, and types nothing", async () => {
  const { session, typed } = openPage({
    shownAfterMs: Infinity,
    pageMadeRoomAfterMs: Infinity,
  });

  const failure = expect(
    typeInFocusedField(session, FIELD, TEXT),
  ).rejects.toThrow(`the keyboard up for ${FIELD}`);
  await vi.advanceTimersByTimeAsync(ELEMENT_TIMEOUT_MS * 2);

  await failure;
  expect(typed).toEqual([]);
});
