import { expect, test } from "vitest";

import { NewestRead } from "./newest-read.ts";

const OK = { status: "ok" } as const;
const FAILED = { status: "error" } as const;

test("takes an older read's answer while the newer one has none yet, then the newer one's", () => {
  const reads = new NewestRead();
  const older = reads.begin();
  const newer = reads.begin();

  expect([older(OK), newer(OK)]).toEqual([true, true]);
});

test("drops an older read's answer once a newer one's was taken, failed or not", () => {
  const reads = new NewestRead();
  const oldest = reads.begin();
  const older = reads.begin();
  const newer = reads.begin();

  expect([newer(OK), older(OK), oldest(FAILED)]).toEqual([true, false, false]);
});

test("still takes an older read's answer once a newer one has failed", () => {
  const reads = new NewestRead();
  const older = reads.begin();
  const newer = reads.begin();

  expect([newer(FAILED), older(OK)]).toEqual([true, true]);
});

test("takes no answer once it has ended, begun before or since", () => {
  const reads = new NewestRead();
  const before = reads.begin();

  reads.end();
  const since = reads.begin();

  expect([before(OK), since(OK)]).toEqual([false, false]);
});
