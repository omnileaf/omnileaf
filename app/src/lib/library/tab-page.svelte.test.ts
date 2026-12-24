import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";

import type { LibraryCategory, LibraryTabId } from "#lib/ipc/bindings.ts";

import { NEW_LIBRARY_LISTING } from "./library-listing";
import { TabPage } from "./tab-page.svelte";

const SHELF = "shelf" as LibraryCategory["id"];
const UNREAD = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, unread: "only" as const },
};

function opened(tab: LibraryTabId): { page: TabPage; asked: unknown[] } {
  const asked: unknown[] = [];
  mockIPC((command, args) => {
    asked.push([command, args]);
    return ["one", "two"];
  });
  const page = new TabPage(tab, {
    listedBy: () => UNREAD,
    onFailure: () => undefined,
  });
  return { page, asked };
}

afterEach(() => {
  clearMocks();
});

test.for<{ tab: LibraryTabId; section: unknown }>([
  { tab: { kind: "all" }, section: { kind: "all" } },
  {
    tab: { kind: "category", id: SHELF },
    section: { kind: "category", id: SHELF },
  },
])(
  "reads the id of every series the $tab.kind tab lists through its filter",
  async ({ tab, section }) => {
    const { page, asked } = opened(tab);

    const read = await page.seriesIds();

    expect(read).toEqual({ status: "ok", data: ["one", "two"] });
    expect(asked).toEqual([
      ["library_series_ids", { section, filter: UNREAD.filter }],
    ]);
  },
);

test("has no series to read for the tab a local library leaves empty", async () => {
  const { page, asked } = opened({ kind: "newChapters" });

  const read = await page.seriesIds();

  expect([read, asked]).toEqual([{ status: "ok", data: [] }, []]);
});
