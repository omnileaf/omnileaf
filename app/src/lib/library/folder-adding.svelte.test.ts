import { expect, test, vi } from "vitest";

import type {
  FolderScan,
  FolderScanState,
  ScanTask,
} from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";

import type { AddFolder } from "./add-folder";
import { FolderAdding } from "./folder-adding.svelte";
import { FolderOrderOffers } from "./folder-order-offers.ts";
import type { ScanId } from "./folder-scans";

const SCAN: FolderScan = {
  name: "Comics",
  series: 3,
  books: 7,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

type AddingStep = Extract<ScanTask, { kind: "adding" }>["step"];

function scanId(scan: number): ScanId {
  return scan as ScanId;
}

function startedScan(scan: number): AddFolder {
  return () =>
    Promise.resolve({
      status: "ok",
      data: { scan: scanId(scan), failure: null },
    });
}

function countingPicks(): { addFolder: AddFolder; picks: () => number } {
  let picks = 0;
  return {
    addFolder: () => {
      picks += 1;
      return startedScan(1)();
    },
    picks: () => picks,
  };
}

function stateOf(
  scan: number,
  revision: number,
  step: AddingStep,
): FolderScanState {
  return {
    scan: scanId(scan),
    revision,
    task: { kind: "adding", startedBy: "page", beingAdded: null, step },
  };
}

function reading(scanned: number): AddingStep {
  return {
    kind: "running",
    count: { stage: "reading", scanned, total: 7 },
  };
}

const ADDED: AddingStep = { kind: "finished", result: SCAN };

test("opens no picker and stays idle when asked first and told not to", async () => {
  const { addFolder, picks } = countingPicks();
  const notices = new Notices();
  const adding = new FolderAdding(addFolder, () => notices, {
    mayPick: () => Promise.resolve(false),
  });

  await adding.add();

  expect([picks(), adding.outcome.kind]).toEqual([0, "idle"]);
});

test("stays enabled while it asks before picking", async () => {
  const { addFolder } = countingPicks();
  const notices = new Notices();
  let answer: (goesOn: boolean) => void = () => {};
  const adding = new FolderAdding(addFolder, () => notices, {
    mayPick: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });

  const added = adding.add();
  const whileAsking = adding.isAdding;
  answer(true);
  await added;

  expect(whileAsking).toBe(false);
});

test("keeps a scan's newer state over an older one heard after it", () => {
  const notices = new Notices();
  const adding = new FolderAdding(countingPicks().addFolder, () => notices);

  adding.follow(stateOf(1, 3, ADDED));
  adding.follow(stateOf(1, 2, reading(2)));

  expect(adding.outcome).toEqual({ kind: "scanned", scan: SCAN });
  expect(adding.finishedShown).toEqual([1]);
});

test("shows its own scan as under way until the core tells how it ended, when the reply comes first", async () => {
  const notices = new Notices();
  const adding = new FolderAdding(startedScan(5), () => notices);

  await adding.add();
  const beforeItWasTold = adding.outcome.kind;
  adding.follow(stateOf(5, 9, ADDED));

  expect(beforeItWasTold).toBe("adding");
  expect(adding.outcome).toEqual({ kind: "scanned", scan: SCAN });
  expect(adding.finishedShown).toEqual([5]);
});

test("never goes back to an older scan heard after a newer one, though it counts it as shown", () => {
  const notices = new Notices();
  const adding = new FolderAdding(countingPicks().addFolder, () => notices);

  adding.follow(stateOf(5, 1, reading(3)));
  adding.follow(stateOf(4, 2, ADDED));

  expect(adding.outcome).toEqual({ kind: "reading", scanned: 3, total: 7 });
  expect(adding.finishedShown).toEqual([4]);
});

test("shows the failure notice of an add it started that failed", async () => {
  const notices = new Notices();
  const shown = vi.spyOn(notices, "show");
  const adding = new FolderAdding(
    () =>
      Promise.resolve({
        status: "ok",
        data: { scan: scanId(1), failure: "folderUnreadable" },
      }),
    () => notices,
  );

  await adding.add();

  expect(shown).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Couldn’t read that folder" }),
  );
});

test("picks from the place of the folder it links, again when a failed link is retried", async () => {
  const notices = new Notices();
  const shown = vi.spyOn(notices, "show");
  const shelf = { name: "Shelf", place: "SD card" };
  const pickedFrom: unknown[] = [];
  const adding = new FolderAdding(
    (linkedBefore) => {
      pickedFrom.push(linkedBefore);
      return Promise.resolve({
        status: "ok",
        data: { scan: scanId(1), failure: "folderUnreadable" },
      });
    },
    () => notices,
  );
  adding.follow(stateOf(1, 1, ADDED));

  await adding.add(shelf);
  shown.mock.lastCall?.[0].action?.run();
  await expect.poll(() => pickedFrom).toHaveLength(2);
  await adding.add();

  expect(pickedFrom).toEqual([shelf, shelf, undefined]);
});

test("takes no add the app started itself, such as a dropped folder", () => {
  const notices = new Notices();
  const adding = new FolderAdding(countingPicks().addFolder, () => notices);

  adding.follow({
    scan: scanId(1),
    revision: 1,
    task: { kind: "adding", startedBy: "app", beingAdded: null, step: ADDED },
  });

  expect([adding.outcome.kind, adding.finishedShown]).toEqual(["idle", []]);
});

test("shows a scan as being added until its folder is named or counted", () => {
  const notices = new Notices();
  const adding = new FolderAdding(countingPicks().addFolder, () => notices);

  adding.follow(
    stateOf(1, 1, {
      kind: "running",
      count: { stage: "finding", found: 0 },
    }),
  );

  expect(adding.outcome.kind).toBe("adding");
});

test("ends an add it showed running once a full list no longer has it", () => {
  const notices = new Notices();
  const adding = new FolderAdding(countingPicks().addFolder, () => notices);
  adding.follow(stateOf(1, 1, reading(2)));

  adding.heardAll([]);

  expect([adding.outcome.kind, adding.isAdding]).toEqual(["idle", false]);
});

test("offers a preset only for the import that finishes successfully", async () => {
  const notices = new Notices();
  const folder = "24" as NonNullable<FolderScan["folder"]>;
  const beingAdded = { name: SCAN.name, location: "/sample/Comics" };
  const adding = new FolderAdding(
    () => Promise.resolve({ status: "ok", data: { scan: scanId(1) } }),
    () => notices,
  );
  const importing = { kind: "importing", beingAdded, folder } as const;
  const finished = { kind: "finished", result: { ...SCAN, folder } } as const;

  await adding.add();
  adding.follow({
    scan: scanId(2),
    revision: 1,
    task: { ...importing, step: finished },
  });
  expect(adding.orderOffers).toEqual([]);
  adding.follow({
    scan: scanId(1),
    revision: 2,
    task: { ...importing, step: { kind: "cancelled" } },
  });
  adding.follow({
    scan: scanId(1),
    revision: 1,
    task: { ...importing, step: finished },
  });

  expect(adding.orderOffers).toEqual([]);
});

test("keeps the preset offer after its count notice is dismissed", async () => {
  const notices = new Notices();
  const folder = "24" as NonNullable<FolderScan["folder"]>;
  const adding = new FolderAdding(startedScan(1), () => notices);
  const result = { ...SCAN, folder };

  const addingFolder = adding.add();
  await Promise.resolve();
  adding.follow(stateOf(1, 1, { kind: "finished", result }));
  await addingFolder;
  adding.dismissLegacy();

  expect(adding.orderOffers).toEqual([{ scan: 1, folder, name: SCAN.name }]);
  adding.dismissOrderOffer(folder);
  expect(adding.orderOffers).toEqual([]);
});

test.each(["desktop", "android"] as const)(
  "offers the %s folder when its scan finishes on a different route before the add replies",
  async (platform) => {
    const notices = new Notices();
    const orders = new FolderOrderOffers();
    const folder = "24" as NonNullable<FolderScan["folder"]>;
    const result = { ...SCAN, folder };
    const reply = Promise.withResolvers<Awaited<ReturnType<AddFolder>>>();
    const command = vi.fn(() => reply.promise);
    const original = new FolderAdding(command, () => notices, { orders });
    const returned = new FolderAdding(command, () => notices, { orders });
    const finished = stateOf(1, 3, { kind: "finished", result });

    const adding = original.addWith(command);
    returned.follow(stateOf(2, 2, { kind: "finished", result }));
    returned.follow(finished);
    expect(returned.orderOffers).toEqual([]);
    reply.resolve({
      status: "ok",
      data:
        platform === "android"
          ? { scan: scanId(1) }
          : { scan: scanId(1), failure: null },
    });
    await adding;

    expect(returned.orderOffers).toEqual([
      { scan: 1, folder, name: SCAN.name },
    ]);
    returned.dismissOrderOffer(folder);
    returned.follow(finished);
    expect(returned.orderOffers).toEqual([]);
  },
);

test("discards a cancelled import and early results from unrelated scans", async () => {
  const notices = new Notices();
  const orders = new FolderOrderOffers();
  const folder = "24" as NonNullable<FolderScan["folder"]>;
  const result = { ...SCAN, folder };
  const reply = Promise.withResolvers<Awaited<ReturnType<AddFolder>>>();
  const command = () => reply.promise;
  const adding = new FolderAdding(command, () => notices, { orders });
  const importing = {
    kind: "importing",
    beingAdded: { name: SCAN.name, location: "/sample/Comics" },
    folder,
  } as const;

  const pending = adding.addWith(command);
  orders.follow({
    scan: scanId(1),
    revision: 3,
    task: { ...importing, step: { kind: "cancelled" } },
  });
  orders.follow({
    scan: scanId(1),
    revision: 2,
    task: { ...importing, step: { kind: "finished", result } },
  });
  orders.follow(stateOf(2, 4, { kind: "finished", result }));
  reply.resolve({ status: "ok", data: { scan: scanId(1) } });
  await pending;
  await adding.addWith(startedScan(2));

  expect(adding.orderOffers).toEqual([]);
});

test("shows an add as under way until the page may move, then how it went", async () => {
  const movable = Promise.withResolvers<undefined>();
  const adding = new FolderAdding(
    () => Promise.resolve({ status: "ok", data: null }),
    () => new Notices(),
    {
      untilMovable: async () => {
        await movable.promise;
      },
    },
  );

  const added = adding.add();
  await vi.waitFor(() => {
    expect(adding.isAdding).toBe(true);
  });
  await new Promise((resolve) => setTimeout(resolve));
  const whilePressed = adding.isAdding;
  movable.resolve(undefined);
  await added;

  expect([whilePressed, adding.isAdding]).toEqual([true, false]);
});
