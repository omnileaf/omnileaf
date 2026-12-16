import { expect, test } from "vitest";

import type {
  StandInKind,
  StandInsAsked,
  StandInsFound,
} from "#lib/ipc/bindings.ts";

import { StandInNumbers, type StandInSource } from "./stand-in-numbers.ts";

type Answer = (asked: readonly StandInsAsked[]) => readonly StandInsFound[];

function numberedInOrder(asked: readonly StandInsAsked[]): StandInsFound[] {
  return asked.map(({ kind, names }) => ({
    kind,
    numbers: names.map((name, at) => ({ name, number: at + 1 })),
  }));
}

function sourceAnswering(answer: Answer): StandInSource & {
  readonly asked: StandInsAsked[][];
  readonly reported: unknown[];
  release(): void;
} {
  const asked: StandInsAsked[][] = [];
  const reported: unknown[] = [];
  const held: (() => void)[] = [];
  return {
    asked,
    reported,
    release: () => {
      for (const answerNow of held.splice(0)) {
        answerNow();
      }
    },
    numbers: (wanted) => {
      asked.push(
        wanted.map(({ kind, names }) => ({ kind, names: [...names] })),
      );
      return new Promise((resolve) => {
        held.push(() => {
          resolve(Promise.resolve().then(() => answer(wanted)));
        });
      });
    },
    reportFailure: (error) => {
      reported.push(error);
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

async function answered(
  source: ReturnType<typeof sourceAnswering>,
): Promise<void> {
  await settled();
  source.release();
  await settled();
}

function shown(numbers: StandInNumbers, kind: StandInKind, name: string) {
  return numbers.numberOf(kind, name);
}

test("shows no number for a name until the library gives one", async () => {
  const numbers = new StandInNumbers();
  const source = sourceAnswering(numberedInOrder);
  numbers.connect(source);

  const before = shown(numbers, "person", "Author A");
  await answered(source);

  expect(before).toBeUndefined();
  expect(shown(numbers, "person", "Author A")).toBe(1);
});

test("asks once for the names shown in one pass, each kind with its own names", async () => {
  const numbers = new StandInNumbers();
  const source = sourceAnswering(numberedInOrder);
  numbers.connect(source);

  shown(numbers, "folder", "Sample Drive");
  shown(numbers, "tag", "Sample Tag A");
  shown(numbers, "folder", "Sample Comics");
  shown(numbers, "folder", "Sample Drive");
  await answered(source);

  expect(source.asked).toEqual([
    [
      { kind: "folder", names: ["Sample Drive", "Sample Comics"] },
      { kind: "tag", names: ["Sample Tag A"] },
    ],
  ]);
});

test("asks about a name once while its answer is on the way", async () => {
  const numbers = new StandInNumbers();
  const source = sourceAnswering(numberedInOrder);
  numbers.connect(source);

  shown(numbers, "server", "sample-server");
  await settled();
  shown(numbers, "server", "sample-server");
  await answered(source);

  expect(source.asked).toHaveLength(1);
});

test("keeps showing a number while asking again after the library changes", async () => {
  const numbers = new StandInNumbers();
  const source = sourceAnswering(numberedInOrder);
  numbers.connect(source);
  shown(numbers, "person", "Author A");
  await answered(source);

  numbers.refresh();
  const whileAsking = shown(numbers, "person", "Author A");
  await answered(source);

  expect(whileAsking).toBe(1);
  expect(source.asked).toHaveLength(2);
});

test("is settled only once every number asked for has come", async () => {
  const numbers = new StandInNumbers();
  const source = sourceAnswering(numberedInOrder);
  numbers.connect(source);

  shown(numbers, "tag", "Sample Tag A");
  const whileQueued = numbers.isSettled;
  await settled();
  const whileAsking = numbers.isSettled;
  await answered(source);

  expect([whileQueued, whileAsking, numbers.isSettled]).toEqual([
    false,
    false,
    true,
  ]);
});

test("reports a failed answer and keeps the numbers it had", async () => {
  const numbers = new StandInNumbers();
  const failure = new Error("the library is closed");
  const source = sourceAnswering(() => {
    throw failure;
  });
  numbers.connect(source);
  numbers.take([
    { kind: "tag", numbers: [{ name: "Sample Tag A", number: 1 }] },
  ]);

  shown(numbers, "tag", "Sample Tag B");
  await answered(source);

  expect(source.reported).toEqual([failure]);
  expect(numbers.hasFailed).toBe(true);
  expect(shown(numbers, "tag", "Sample Tag A")).toBe(1);
  expect(shown(numbers, "tag", "Sample Tag B")).toBeUndefined();
});

test("is no longer failed once the numbers it could not have come", async () => {
  const numbers = new StandInNumbers();
  let fails = true;
  const source = sourceAnswering((asked) => {
    if (fails) {
      throw new Error("the library is closed");
    }
    return numberedInOrder(asked);
  });
  numbers.connect(source);
  shown(numbers, "tag", "Sample Tag A");
  await answered(source);
  const afterFailing = numbers.hasFailed;

  fails = false;
  numbers.refresh();
  shown(numbers, "tag", "Sample Tag A");
  await answered(source);

  expect([afterFailing, numbers.hasFailed]).toEqual([true, false]);
});
