import type { FakeBackend } from "./fake-backend.ts";

export interface HeldReads {
  isHolding: boolean;
  readonly waiting: PromiseWithResolvers<undefined>[];
}

export async function answerOnceReleased(reads: HeldReads): Promise<void> {
  if (!reads.isHolding) {
    return;
  }
  const answer = Promise.withResolvers<undefined>();
  reads.waiting.push(answer);
  await answer.promise;
}

export function releaseEvery(reads: HeldReads): void {
  reads.isHolding = false;
  for (const answer of reads.waiting.splice(0)) {
    answer.resolve(undefined);
  }
}

export function answeringOnceReleased<Answers extends Partial<FakeBackend>>(
  reads: HeldReads,
  backend: Answers,
): Answers {
  return Object.fromEntries(
    Object.entries(backend).map(([name, answer]) => [
      name,
      typeof answer === "function"
        ? async (...asked: unknown[]) => {
            await answerOnceReleased(reads);
            return Reflect.apply(answer, undefined, asked) as unknown;
          }
        : answer,
    ]),
  ) as unknown as Answers;
}
