import { expect, test } from "vitest";

import { OWN_NAME } from "#lib/screenshot-mode/stand-ins.ts";

import { chipsOf } from "./active-filters";
import { NEW_LIBRARY_LISTING } from "./library-listing";

const ONLY_ADULT_UNREAD = {
  ...NEW_LIBRARY_LISTING.filter,
  started: "hide",
  adult: "only",
} as const;

test("shows no chip for a saved 18+ choice while 18+ series are left out", () => {
  const labels = (leavesOutAdult: boolean) =>
    chipsOf(ONLY_ADULT_UNREAD, OWN_NAME, undefined, { leavesOutAdult }).map(
      ({ label }) => label,
    );

  expect([labels(true), labels(false)]).toEqual([
    ["Unread"],
    ["Unread", "18+ only"],
  ]);
});
