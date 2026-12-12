import { expect, test } from "vitest";

import type { commands, FolderRescan, IpcError } from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { CoalescedRescan } from "./coalesced-rescan";

type Rescanned = Awaited<ReturnType<typeof commands.rescanLibraryFolders>>;

class HeldRescans {
  readonly started: number[] = [];
  readonly #releases: ((rescanned: Rescanned) => void)[] = [];

  readonly rescan = (): Promise<Rescanned> => {
    this.started.push(this.started.length + 1);
    return new Promise((release) => this.#releases.push(release));
  };

  async release(rescanned: Rescanned = { status: "ok", data: [] }) {
    this.#releases.shift()?.(rescanned);
    await new Promise((settled) => setTimeout(settled, 0));
  }
}

function shownNotices() {
  const shown: Notice[] = [];
  return { shown, show: (notice: Notice) => shown.push(notice) };
}

const UNREACHABLE: FolderRescan = {
  id: "folder" as FolderRescan["id"],
  name: "Comics",
  outcome: { kind: "unreachable" },
};

test("runs one rescan at a time and one more for all requests made while it runs", async () => {
  const rescans = new HeldRescans();
  const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());

  coalesced.request();
  coalesced.request();
  coalesced.request();
  const whileFirstRan = rescans.started.length;
  await rescans.release();
  const afterFirst = rescans.started.length;
  await rescans.release();

  expect([whileFirstRan, afterFirst, rescans.started.length]).toEqual([
    1, 2, 2,
  ]);
});

test("rescans again for a request made after the last one ended", async () => {
  const rescans = new HeldRescans();
  const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());

  coalesced.request();
  await rescans.release();
  coalesced.request();

  expect(rescans.started).toHaveLength(2);
});

test("says the library couldn't be rescanned when the core refuses", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const refused: IpcError = {
    code: "folderUnreadable",
    message: "the folder could not be read",
  };
  const coalesced = new CoalescedRescan(rescans.rescan, notices);

  coalesced.request();
  await rescans.release({ status: "error", error: refused });

  expect(notices.shown.map(({ title }) => title)).toEqual([
    "Couldn’t rescan your library. Try again.",
  ]);
});

test("says the library couldn't be rescanned when no folder could be reached", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const coalesced = new CoalescedRescan(rescans.rescan, notices);

  coalesced.request();
  await rescans.release({ status: "ok", data: [UNREACHABLE] });

  expect(notices.shown.map(({ title }) => title)).toEqual([
    "Couldn’t rescan your library. Try again.",
  ]);
});
