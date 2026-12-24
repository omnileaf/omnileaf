import { expect, test } from "vitest";

import { NewestRead } from "./newest-read.ts";

test("takes only the read begun last as the newest, whichever answers first", () => {
  const reads = new NewestRead();

  const isOlderNewest = reads.begin();
  const isNewerNewest = reads.begin();

  expect([isOlderNewest(), isNewerNewest()]).toEqual([false, true]);
});

test("takes no read as the newest once it has ended, begun before or since", () => {
  const reads = new NewestRead();
  const isBeforeNewest = reads.begin();

  reads.end();
  const isSinceNewest = reads.begin();

  expect([isBeforeNewest(), isSinceNewest()]).toEqual([false, false]);
});
