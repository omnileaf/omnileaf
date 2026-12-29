import { expect, test } from "vitest";

import type { LibraryCategory } from "#lib/ipc/bindings.ts";

import { ALL_SERIES, OPENS_ON_LAST_TAB } from "./library-tab.svelte.ts";
import type { ArrangedTab } from "./library-tabs.ts";
import { opensOnChoices, shownOpensOn } from "./opens-on-choices.ts";

const TABS: readonly ArrangedTab[] = [
  { id: { kind: "all" }, name: "All", isHidden: false },
  { id: { kind: "newChapters" }, name: "New chapters", isHidden: true },
  {
    id: { kind: "category", id: "reading" as LibraryCategory["id"] },
    name: "Reading",
    isHidden: false,
  },
];

test("offers the tab used last, then the tabs that show in their order", () => {
  expect(opensOnChoices(TABS, false)).toEqual([
    { value: OPENS_ON_LAST_TAB, label: "The tab used last" },
    { value: ALL_SERIES, label: "All" },
    { value: "reading", label: "Reading" },
  ]);
});

test("names no category while screenshot mode is on", () => {
  const labels = opensOnChoices(TABS, true).map(({ label }) => label);

  expect(labels).toHaveLength(3);
  expect(labels).not.toContain("Reading");
});

test.each([
  [OPENS_ON_LAST_TAB, OPENS_ON_LAST_TAB],
  ["reading", "reading"],
  ["new-chapters", ALL_SERIES],
  ["gone", ALL_SERIES],
])("shows %s as %s", (chosen, shown) => {
  expect(shownOpensOn(chosen, opensOnChoices(TABS, false))).toBe(shown);
});
