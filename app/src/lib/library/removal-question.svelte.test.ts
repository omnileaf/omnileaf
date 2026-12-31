import { expect, test } from "vitest";

import type { RemovalTarget } from "#lib/ipc/bindings.ts";

import { seriesTargets } from "./removal-notice.ts";
import {
  type RemovalAnswer,
  RemovalQuestion,
} from "./removal-question.svelte.ts";

type SeriesId = Extract<RemovalTarget, { kind: "series" }>["id"];

const FIRST = seriesTargets(["series-1" as SeriesId]);
const SECOND = seriesTargets(["series-2" as SeriesId]);

const ignored = () => undefined;

test("closes its own question once the answer is through", async () => {
  const question = new RemovalQuestion();
  const answers: RemovalAnswer<string>[] = [];
  question.ask(FIRST);

  await question.answer(
    () => Promise.resolve("gone"),
    (answer) => answers.push(answer),
  );

  expect(answers).toEqual([
    { targets: FIRST, outcome: "gone", closedTheQuestion: true },
  ]);
  expect(question.targets).toBeUndefined();
});

test("leaves a newer question open and free to answer while an older answer is on its way", async () => {
  const question = new RemovalQuestion();
  const first = Promise.withResolvers<undefined>();
  const answers: RemovalAnswer<undefined>[] = [];
  question.ask(FIRST);
  const answered = question.answer(
    () => first.promise,
    (answer) => answers.push(answer),
  );
  expect(question.isBusy).toBe(true);
  question.leave();
  question.ask(SECOND);
  expect(question.isBusy).toBe(false);

  first.resolve(undefined);
  await answered;

  expect(answers).toMatchObject([{ targets: FIRST, closedTheQuestion: false }]);
  expect(question.targets).toEqual(SECOND);
});

test("stays busy with the newer answer once the older one is through", async () => {
  const question = new RemovalQuestion();
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  question.ask(FIRST);
  const older = question.answer(() => first.promise, ignored);
  question.ask(SECOND);
  const newer = question.answer(() => second.promise, ignored);

  first.resolve(undefined);
  await older;
  expect(question.isBusy).toBe(true);
  second.resolve(undefined);
  await newer;

  expect(question.isBusy).toBe(false);
});

test("answers a question only once", async () => {
  const question = new RemovalQuestion();
  const removed: unknown[] = [];
  const pending = Promise.withResolvers<undefined>();
  const remove = (targets: RemovalTarget[]) => {
    removed.push(targets);
    return pending.promise;
  };
  question.ask(FIRST);

  const once = question.answer(remove, ignored);
  await question.answer(remove, ignored);
  pending.resolve(undefined);
  await once;

  expect(removed).toEqual([FIRST]);
});
