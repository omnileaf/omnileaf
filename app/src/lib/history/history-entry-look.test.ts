import { expect, test } from "vitest";

import { ANDROID_LIST_COVER } from "#lib/library/list-row-look.ts";
import { realLook } from "#lib/library/series-look.ts";
import type { HistoryEntry, Platform } from "#lib/ipc/bindings.ts";

import { historyEntryLook, historySeriesLook } from "./history-entry-look.ts";

test("leaves Android's finished books without a bar, in one continuous track", () => {
  const look = historyEntryLook("android", "medium");

  expect([look.showsFinishedBar, look.barTrack]).toEqual([false, "continuous"]);
});

test("gives Android's rows and skeleton the list cover", () => {
  const look = historyEntryLook("android", "medium");

  expect(look.cover).toBe(ANDROID_LIST_COVER);
  expect(look.coverSkeleton).toContain(ANDROID_LIST_COVER);
});

test.each(["android", "ios", "linux", "macos", "windows"] as const)(
  "opens a day's latest book from its series' row on Android alone, not differently on %s",
  (platform) => {
    expect(historyEntryLook(platform, "medium").opensLatest).toBe(
      platform === "android",
    );
  },
);

test("gives an Android tablet alone taller rows for a series' books", () => {
  const rowOn = (platform: Platform, isTablet: boolean): string =>
    historyEntryLook(platform, "medium", isTablet).bookRow;

  expect(rowOn("android", true)).not.toBe(rowOn("android", false));
  expect(rowOn("ios", true)).toBe(rowOn("ios", false));
});

test("leaves an iPhone's finished books without a bar, and keeps an iPad's", () => {
  const drawsBar = (["compact", "medium"] as const).map(
    (width) => historyEntryLook("ios", width).showsFinishedBar,
  );

  expect(drawsBar).toEqual([false, true]);
});

test.each(["linux", "macos", "windows"] as const)(
  "draws no bar on %s for a book read to its end",
  (platform) => {
    expect(historyEntryLook(platform, "expanded").showsFinishedBar).toBe(false);
  },
);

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
