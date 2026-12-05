import { expect, test } from "vitest";

import matches from "../../../../crates/omnileaf-sync-proto/tests/golden/norm_matches.json";

import { labelKey } from "./label-key.ts";

test.each(matches.same)("joins %j and %j as the core does", (one, other) => {
  expect(labelKey(one)).toBe(labelKey(other));
});

test.each(matches.apart)(
  "keeps %j and %j apart as the core does",
  (one, other) => {
    expect(labelKey(one)).not.toBe(labelKey(other));
  },
);
