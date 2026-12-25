import { expect, test } from "vitest";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import {
  leavingTheApp,
  leavingToLookFor,
  ownExcursions,
  rescanLeftUnread,
} from "./own-excursions";

test("knows the app's own screen is open until the command that opened it answers", async () => {
  let answer: (value: string) => void = () => undefined;
  const pick = leavingTheApp(
    () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
  );

  const picking = pick();
  const whileOpen = ownExcursions.isOpen;
  answer("picked");
  await picking;

  expect([whileOpen, ownExcursions.isOpen]).toEqual([true, false]);
});

test("knows the app's own screen is closed when opening it failed", async () => {
  const pick = leavingTheApp(() => Promise.reject(new Error("no picker")));

  await pick().catch(() => undefined);

  expect(ownExcursions.isOpen).toBe(false);
});

const FOLDER = "5a4d1e00-0000-4000-8002-000000000002" as LibraryFolder["id"];

function lookingForAFolder() {
  const picked = Promise.withResolvers<string | null>();
  const find = leavingToLookFor<[LibraryFolder["id"]], string | null>(
    () => picked.promise,
    (id) => id,
    (answer) => answer === null,
  );
  return { picked, finding: find(FOLDER) };
}

async function settled(): Promise<void> {
  await new Promise((done) => setTimeout(done, 0));
}

for (const { ends, answer, rescanned } of [
  { ends: "with nothing chosen", answer: null, rescanned: [FOLDER] },
  { ends: "with a folder it read", answer: "read", rescanned: [] },
]) {
  test(`${rescanned.length > 0 ? "rescans" : "leaves alone"} the folder looked for once the picker is left ${ends}`, async () => {
    const read: string[] = [];
    const { picked, finding } = lookingForAFolder();
    ownExcursions.hidden();
    rescanLeftUnread(ownExcursions.returned(), (id) => read.push(id));
    await settled();
    const beforeTheAnswer = [...read];

    picked.resolve(answer);
    await finding;
    await settled();

    expect([beforeTheAnswer, read]).toEqual([[], rescanned]);
  });
}

test("rescans the folder looked for once when looking for it failed", async () => {
  const read: string[] = [];
  const { picked, finding } = lookingForAFolder();
  ownExcursions.hidden();
  picked.reject(new Error("no picker"));
  await finding.catch(() => undefined);

  rescanLeftUnread(ownExcursions.returned(), (id) => read.push(id));
  await settled();

  expect(read).toEqual([FOLDER]);
});

test("sees to a folder looked for from a screen the app left for, on the way back", async () => {
  const { picked, finding } = lookingForAFolder();
  const whileLeaving = ownExcursions.seesTo(FOLDER);
  ownExcursions.hidden();
  picked.resolve(null);
  await finding;
  await settled();
  const whileAway = ownExcursions.seesTo(FOLDER);
  ownExcursions.returned();
  const onceBack = ownExcursions.seesTo(FOLDER);

  expect(await Promise.all([whileLeaving, whileAway, onceBack])).toEqual([
    true,
    true,
    false,
  ]);
});

for (const { ends, answer, isSeenTo } of [
  { ends: "with nothing chosen", answer: null, isSeenTo: false },
  { ends: "with a folder it read", answer: "read", isSeenTo: true },
]) {
  test(`${isSeenTo ? "sees" : "does not see"} to a folder looked for ${ends} beside an app that never left`, async () => {
    const { picked, finding } = lookingForAFolder();
    const whileLooking = ownExcursions.seesTo(FOLDER);
    picked.resolve(answer);
    await finding;

    expect(await whileLooking).toBe(isSeenTo);
  });
}
