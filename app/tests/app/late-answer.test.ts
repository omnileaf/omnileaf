import { expect, test } from "vitest";

import { type AnswerDebugger, holdAnswer } from "./late-answer.ts";

const METHOD = "app.example.Plugin.answer";
const LATE_BY_MS = 20;

class FakeDebugger implements AnswerDebugger {
  readonly #released = Promise.withResolvers<undefined>();

  constructor(private readonly stops: boolean) {}

  get released(): Promise<undefined> {
    return this.#released.promise;
  }

  tell(): void {
    return undefined;
  }

  quit(): void {
    this.#released.resolve(undefined);
  }

  untilPrinted(text: string, what: string): Promise<void> {
    return text === "Breakpoint hit" && !this.stops
      ? Promise.reject(new Error(`${what} was not ready`))
      : Promise.resolve();
  }
}

test("lets go of an answer whose asker hears nothing until then", async () => {
  const debug = new FakeDebugger(true);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () => debug.released),
  ).resolves.toBeUndefined();
});

test("names the method Android never reached instead of waiting for its asker", async () => {
  const debug = new FakeDebugger(false);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () => debug.released),
  ).rejects.toThrow(`the debugger's stop in ${METHOD} was not ready`);
});

test("fails with the asker's own error", async () => {
  const debug = new FakeDebugger(true);

  await expect(
    holdAnswer(debug, METHOD, LATE_BY_MS, () =>
      Promise.reject(new Error("the page is gone")),
    ),
  ).rejects.toThrow("the page is gone");
});
