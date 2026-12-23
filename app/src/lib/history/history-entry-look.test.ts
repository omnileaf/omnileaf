import { expect, test } from "vitest";

import { ANDROID_LIST_COVER } from "#lib/library/list-row-look.ts";
import { realLook } from "#lib/library/series-look.ts";
import type { HistoryEntry } from "#lib/ipc/bindings.ts";

import { historyEntryLook, historySeriesLook } from "./history-entry-look.ts";

test.each(["compact", "medium"] as const)(
  "leaves finished books without a bar on a %s Android screen, in one continuous track",
  (widthClass) => {
    const look = historyEntryLook("android", widthClass);

    expect([look.showsFinishedBar, look.barTrack]).toEqual([
      false,
      "continuous",
    ]);
  },
);

test("gives an Android phone's rows and skeleton the list cover, and a tablet's today's cover", () => {
  const phone = historyEntryLook("android", "compact");
  const tablet = historyEntryLook("android", "medium");
  const todays = historyEntryLook("ios", "medium");

  expect(phone.cover).toBe(ANDROID_LIST_COVER);
  expect(phone.coverSkeleton).toContain(ANDROID_LIST_COVER);
  expect([tablet.cover, tablet.coverSkeleton]).toEqual([
    todays.cover,
    todays.coverSkeleton,
  ]);
});

test("keeps an iPhone's finished books' bars on the split track", () => {
  const look = historyEntryLook("ios", "compact");

  expect([look.showsFinishedBar, look.barTrack]).toEqual([true, "split"]);
});

test("ties a History cover to its book, so another book of the series never borrows it", () => {
  const entry = {
    book: "0190a3e4-0000-8000-8000-000000000001",
    series: "0190a3e4-0000-8000-8000-000000000101",
    seriesNumber: 1,
    seriesTitle: "Sample Series 01",
    cover: "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1/1",
  } as HistoryEntry;
  const next = {
    ...entry,
    book: "0190a3e4-0000-8000-8000-000000000002",
  } as HistoryEntry;

  const owners = [entry, next].map((one) => {
    const { cover } = historySeriesLook(one, realLook);
    return cover.kind === "picture" ? cover.owner : undefined;
  });

  expect(owners).toEqual([`book:${entry.book}`, `book:${next.book}`]);
});
