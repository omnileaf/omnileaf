import { expect, test } from "vitest";

import type { commands, FolderRescan, IpcError } from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { CoalescedRescan } from "./coalesced-rescan";

type Rescanned = Awaited<ReturnType<typeof commands.rescanLibraryFolders>>;

class HeldRescans {
  readonly started: number[] = [];
  inFlight = 0;
  mostInFlight = 0;
  readonly #releases: ((rescanned: Rescanned) => void)[] = [];

  readonly rescan = (): Promise<Rescanned> => {
    this.started.push(this.started.length + 1);
    this.inFlight += 1;
    this.mostInFlight = Math.max(this.mostInFlight, this.inFlight);
    return new Promise((release) => this.#releases.push(release)).then(
      (rescanned) => {
        this.inFlight -= 1;
        return rescanned as Rescanned;
      },
    );
  };

  async release(rescanned: Rescanned = { status: "ok", data: [] }) {
    this.#releases.shift()?.(rescanned);
    await new Promise((settled) => setTimeout(settled, 0));
  }
}

function settledOf<T>(promise: Promise<T>): { value: T | undefined } {
  const settled: { value: T | undefined } = { value: undefined };
  void promise.then((value) => {
    settled.value = value;
  });
  return settled;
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

const REFUSED: IpcError = {
  code: "folderUnreadable",
  message: "the folder could not be read",
};

test("runs one rescan at a time and one more for all requests made while it runs", async () => {
  const rescans = new HeldRescans();
  const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());

  void coalesced.request("shown");
  void coalesced.request("shown");
  void coalesced.request("shown");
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

  void coalesced.request("shown");
  await rescans.release();
  void coalesced.request("shown");

  expect(rescans.started).toHaveLength(2);
});

test("says the library couldn't be rescanned when the core refuses", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const coalesced = new CoalescedRescan(rescans.rescan, notices);

  void coalesced.request("shown");
  await rescans.release({ status: "error", error: REFUSED });

  expect(notices.shown.map(({ title }) => title)).toEqual([
    "Couldn’t rescan your library. Try again.",
  ]);
});

test("says the library couldn't be rescanned when no folder could be reached", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const coalesced = new CoalescedRescan(rescans.rescan, notices);

  void coalesced.request("shown");
  await rescans.release({ status: "ok", data: [UNREACHABLE] });

  expect(notices.shown.map(({ title }) => title)).toEqual([
    "Couldn’t rescan your library. Try again.",
  ]);
});

test("settles a request made while a rescan runs only after the next rescan, with its result", async () => {
  const rescans = new HeldRescans();
  const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());
  const later: Rescanned = { status: "ok", data: [UNREACHABLE] };

  void coalesced.request("quiet");
  const served = settledOf(coalesced.request("shown"));
  await rescans.release({ status: "ok", data: [] });
  const afterFirst = served.value;
  await rescans.release(later);

  expect([afterFirst, served.value]).toEqual([undefined, later]);
});

test("settles every request waiting on a failed rescan with the failure and says so once", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const coalesced = new CoalescedRescan(rescans.rescan, notices);
  const failed: Rescanned = { status: "error", error: REFUSED };

  void coalesced.request("quiet");
  const fromSeries = settledOf(coalesced.request("shown"));
  const fromHiddenTypes = settledOf(coalesced.request("shown"));
  await rescans.release();
  await rescans.release(failed);

  expect({
    series: fromSeries.value,
    hiddenTypes: fromHiddenTypes.value,
    titles: notices.shown.map(({ title }) => title),
  }).toEqual({
    series: failed,
    hiddenTypes: failed,
    titles: ["Couldn’t rescan your library. Try again."],
  });
});

test("says nothing when only quiet requests wait on a failed rescan", async () => {
  const rescans = new HeldRescans();
  const notices = shownNotices();
  const coalesced = new CoalescedRescan(rescans.rescan, notices);

  const served = settledOf(coalesced.request("quiet"));
  await rescans.release({ status: "error", error: REFUSED });

  expect([served.value, notices.shown]).toEqual([
    { status: "error", error: REFUSED },
    [],
  ]);
});

test("settles its requests as thrown and reports the failure when the rescan throws", async () => {
  const notices = shownNotices();
  const broken = new Error("the rescan broke");
  const reported: unknown[] = [];
  const listen = (event: ErrorEvent): void => {
    reported.push(event.error);
    event.preventDefault();
  };
  const coalesced = new CoalescedRescan(() => Promise.reject(broken), notices);
  window.addEventListener("error", listen);

  const served = await coalesced.request("shown");
  window.removeEventListener("error", listen);

  expect([served, reported, notices.shown]).toEqual([
    { status: "thrown" },
    [broken],
    [],
  ]);
});

const ASKERS = ["launch", "return to view", "series page"] as const;

function orders<T>(items: readonly T[]): T[][] {
  return items.length === 0
    ? [[]]
    : items.flatMap((item, at) =>
        orders(items.filter((_, other) => other !== at)).map((rest) => [
          item,
          ...rest,
        ]),
      );
}

for (const order of orders(ASKERS)) {
  test(`never rescans twice at once when ${order.join(", then ")} ask within one rescan`, async () => {
    const rescans = new HeldRescans();
    const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());

    for (const asker of order) {
      void coalesced.request(asker === "series page" ? "shown" : "quiet");
    }
    await rescans.release();
    await rescans.release();
    await rescans.release();

    expect([rescans.mostInFlight, rescans.started.length]).toEqual([1, 2]);
  });
}

test("tells its listeners once each rescan has ended, whatever came of it, until they stop", async () => {
  const rescans = new HeldRescans();
  const coalesced = new CoalescedRescan(rescans.rescan, shownNotices());
  let heard = 0;
  const stop = coalesced.onRescanned(() => {
    heard += 1;
  });

  void coalesced.request("quiet");
  const whileRunning = heard;
  await rescans.release({ status: "ok", data: [UNREACHABLE] });
  const afterUnreachable = heard;
  void coalesced.request("quiet");
  await rescans.release({ status: "error", error: REFUSED });
  const afterRefusal = heard;
  stop();
  void coalesced.request("quiet");
  await rescans.release();

  expect([whileRunning, afterUnreachable, afterRefusal, heard]).toEqual([
    0, 1, 2, 2,
  ]);
});
