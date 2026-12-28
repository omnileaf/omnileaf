import { expect, test, vi } from "vitest";

import type {
  FolderScanState,
  LibraryFolder,
  ScanTask,
} from "#lib/ipc/bindings.ts";

import {
  allHeard,
  type FolderScanFollower,
  type FolderScanSource,
  followFolderScans,
  type Heard,
  oneHeard,
  type ScanId,
  scansOnceMovable,
} from "./folder-scans";
import type { FolderList } from "./library-folders.svelte";
import { Rescans } from "./rescans.svelte";

type RescanStep = Extract<ScanTask, { kind: "rescanning" }>["step"];

const COMICS = {
  id: "2" as LibraryFolder["id"],
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} satisfies LibraryFolder;
const MANGA = { ...COMICS, id: "3" as LibraryFolder["id"], name: "Manga" };

const READING: RescanStep = {
  kind: "running",
  count: { stage: "reading", scanned: 2, total: 7 },
};
const UP_TO_DATE: RescanStep = {
  kind: "finished",
  result: {
    id: COMICS.id,
    name: COMICS.name,
    outcome: {
      kind: "rescanned",
      added: 0,
      updated: 0,
      moved: 0,
      removed: 0,
      unreadableBooks: 0,
      unsupportedBooks: 0,
      unreadableFolders: 0,
    },
  },
};

function rescanOf(
  folder: LibraryFolder,
  scan: number,
  revision: number,
  step: RescanStep,
): FolderScanState {
  return {
    scan: scan as ScanId,
    revision,
    task: { kind: "rescanning", folder: folder.id, step },
  };
}

class HeldSource implements FolderScanSource {
  readonly asked: string[] = [];
  readonly forgotten: ScanId[][] = [];
  told: (heard: Heard) => void = () => undefined;
  #listening = Promise.withResolvers<undefined>();
  #reading = Promise.withResolvers<readonly FolderScanState[]>();

  readonly read = (): Promise<readonly FolderScanState[]> => {
    this.asked.push("read");
    return this.#reading.promise;
  };

  readonly listen = async (
    onHeard: (heard: Heard) => void,
  ): Promise<() => void> => {
    this.asked.push("listen");
    await this.#listening.promise;
    this.told = onHeard;
    return () => {
      this.asked.push("unlisten");
    };
  };

  readonly forget = (scans: ScanId[]): Promise<void> => {
    this.forgotten.push(scans);
    return Promise.resolve();
  };

  listened(): void {
    this.#listening.resolve(undefined);
  }

  answerRead(states: readonly FolderScanState[]): void {
    this.#reading.resolve(states);
  }

  failRead(error: Error): void {
    this.#reading.reject(error);
  }
}

class HeardStates implements FolderScanFollower {
  readonly heard: FolderScanState[] = [];
  finishedShown: readonly ScanId[] = [];

  follow(state: FolderScanState): void {
    this.heard.push(state);
  }

  heardAll(states: readonly FolderScanState[]): void {
    this.heard.push(...states);
  }
}

function listedFolders(...linked: LibraryFolder[]): FolderList {
  return { kind: "loaded", home: undefined, linked };
}

function rescansFollowing(list: () => FolderList): Rescans {
  return new Rescans(
    () => new Promise(() => undefined),
    () => new Promise(() => undefined),
    list,
  );
}

function rescansOf(...listed: LibraryFolder[]): Rescans {
  return rescansFollowing(() => listedFolders(...listed));
}

async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
}

test("listens before it reads, so no state falls between the two", async () => {
  const source = new HeldSource();
  followFolderScans(source, []);
  await settled();
  const beforeListening = [...source.asked];

  source.listened();
  await settled();

  expect(beforeListening).toEqual(["listen"]);
  expect(source.asked).toEqual(["listen", "read"]);
});

test("keeps a live completion when the initial read answers with an earlier empty snapshot", async () => {
  const source = new HeldSource();
  const rescans = rescansOf(COMICS);
  followFolderScans(source, [rescans]);
  source.listened();
  await settled();

  source.told({ kind: "one", state: rescanOf(COMICS, 1, 2, UP_TO_DATE) });
  expect(rescans.status.kind).toBe("finished");
  source.answerRead([]);
  await settled();

  expect(rescans.status.kind).toBe("finished");
});

test("keeps a live empty replacement when the initial read answers with an earlier completion", async () => {
  const source = new HeldSource();
  const rescans = rescansOf(COMICS);
  followFolderScans(source, [rescans]);
  source.listened();
  await settled();

  source.told({ kind: "all", states: [] });
  source.answerRead([rescanOf(COMICS, 1, 2, UP_TO_DATE)]);
  await settled();

  expect(rescans.status.kind).toBe("idle");
});

test("reads other retained scans without retelling an already heard completion", async () => {
  const source = new HeldSource();
  const completed = rescanOf(COMICS, 2, 3, UP_TO_DATE);
  const retained = rescanOf(MANGA, 1, 1, UP_TO_DATE);
  const ended: FolderScanState[] = [];
  followFolderScans(source, [], {
    onEnded: (states) => {
      ended.push(...states);
    },
  });
  source.listened();
  await settled();

  source.told({ kind: "one", state: completed });
  source.answerRead([retained, rescanOf(COMICS, 2, 2, UP_TO_DATE)]);
  await settled();

  expect(ended).toEqual([completed, retained]);
});

test("keeps following live scans after the initial read fails", async () => {
  const source = new HeldSource();
  const rescans = rescansOf(COMICS);
  const reported = vi
    .spyOn(globalThis, "reportError")
    .mockImplementation(() => {});
  const error = new Error("could not read the scans");
  try {
    followFolderScans(source, [rescans]);
    source.listened();
    await settled();

    source.failRead(error);
    await settled();
    source.told({ kind: "one", state: rescanOf(COMICS, 1, 2, UP_TO_DATE) });

    expect(reported).toHaveBeenCalledWith(error);
    expect(rescans.status.kind).toBe("finished");
  } finally {
    reported.mockRestore();
  }
});

test("stops listening once it is stopped before the listener was set up", async () => {
  const source = new HeldSource();
  const stop = followFolderScans(source, []);
  await settled();

  stop();
  source.listened();
  await settled();

  expect(source.asked).toEqual(["listen", "unlisten"]);
});

test("forgets the ended scans its followers showed once it is stopped", () => {
  const source = new HeldSource();
  const follower = new HeardStates();
  follower.finishedShown = [4 as ScanId];
  const stop = followFolderScans(source, [follower]);

  stop();

  expect(source.forgotten).toEqual([[4]]);
});

test("asks for the list again once per ended scan it hears and once per read", async () => {
  const source = new HeldSource();
  let reloads = 0;
  followFolderScans(source, [], {
    onEnded: () => {
      reloads += 1;
    },
  });
  source.listened();
  await settled();
  source.answerRead([
    rescanOf(COMICS, 1, 2, UP_TO_DATE),
    rescanOf(MANGA, 2, 3, UP_TO_DATE),
  ]);
  await settled();

  source.told({ kind: "one", state: rescanOf(COMICS, 3, 4, READING) });
  source.told({ kind: "one", state: rescanOf(COMICS, 3, 5, UP_TO_DATE) });

  expect(reloads).toBe(2);
});

test("ends a rescan it showed once it ends, though its folder is gone from the list", () => {
  const rescans = rescansOf();
  rescans.status = { kind: "reading", scanned: 2, total: 7, folder: COMICS };

  rescans.follow(rescanOf(COMICS, 1, 2, UP_TO_DATE));

  expect([rescans.status.kind, rescans.isBusy]).toEqual(["idle", false]);
  expect(rescans.finishedShown).toEqual([1]);
});

test("shows a rescan of another folder than the one it showed", () => {
  const rescans = rescansOf(COMICS, MANGA);
  rescans.follow(rescanOf(COMICS, 1, 1, UP_TO_DATE));

  rescans.follow(rescanOf(MANGA, 2, 2, READING));

  expect(rescans.status).toEqual({
    kind: "reading",
    scanned: 2,
    total: 7,
    folder: MANGA,
  });
});

test("keeps a rescan's newer state over an older one heard after it", () => {
  const rescans = rescansOf(COMICS);

  rescans.follow(rescanOf(COMICS, 1, 3, UP_TO_DATE));
  rescans.follow(rescanOf(COMICS, 1, 2, READING));

  expect(rescans.status.kind).toBe("finished");
});

test("marks only the ended rescans it showed as shown", () => {
  const rescans = rescansOf(COMICS);

  rescans.follow(rescanOf(COMICS, 1, 1, READING));
  rescans.follow(rescanOf(COMICS, 1, 2, UP_TO_DATE));
  rescans.follow(rescanOf(COMICS, 2, 3, READING));

  expect(rescans.finishedShown).toEqual([1]);
});

test("shows the newer rescan state once its folder is listed", () => {
  let list: FolderList = { kind: "loading" };
  const rescans = rescansFollowing(() => list);
  const older = rescanOf(COMICS, 1, 1, READING);
  rescans.follow(rescanOf(COMICS, 1, 2, UP_TO_DATE));

  rescans.follow(older);
  rescans.heardAll([older]);
  list = listedFolders(COMICS);
  rescans.showPending();

  expect(rescans.status.kind).toBe("finished");
  expect(rescans.finishedShown).toEqual([1]);
});

test("keeps a completion when reading the folders fails", () => {
  let list: FolderList = { kind: "loading" };
  const rescans = rescansFollowing(() => list);
  rescans.follow(rescanOf(COMICS, 1, 1, UP_TO_DATE));

  list = { kind: "failed" };
  rescans.showPending();

  expect(rescans.finishedShown).toEqual([]);

  list = listedFolders(COMICS);
  rescans.showPending();

  expect(rescans.status.kind).toBe("finished");
});

test("drops pending progress once a replacement no longer has the scan", () => {
  let list: FolderList = { kind: "loading" };
  const rescans = rescansFollowing(() => list);
  rescans.follow(rescanOf(COMICS, 1, 1, READING));

  rescans.heardAll([]);
  list = listedFolders(COMICS);
  rescans.showPending();

  expect(rescans.status.kind).toBe("idle");
});

test("acknowledges a superseded completion for a known folder", () => {
  const rescans = rescansOf(COMICS, MANGA);
  rescans.follow(rescanOf(MANGA, 2, 2, READING));

  rescans.follow(rescanOf(COMICS, 1, 3, UP_TO_DATE));

  expect(rescans.status).toMatchObject({ kind: "reading", folder: MANGA });
  expect(rescans.finishedShown).toEqual([1]);
});

test("ends a rescan it showed running once a full list no longer has it", () => {
  const rescans = rescansOf(COMICS);
  rescans.follow(rescanOf(COMICS, 1, 1, READING));

  rescans.heardAll([]);

  expect([rescans.status.kind, rescans.isBusy]).toEqual(["idle", false]);
});

test("keeps a rescan it shows running while a full list still has it", () => {
  const rescans = rescansOf(COMICS);
  const running = rescanOf(COMICS, 1, 1, READING);
  rescans.follow(running);

  rescans.heardAll([running]);

  expect(rescans.status.kind).toBe("reading");
});

const HEARD_STATE: FolderScanState = {
  scan: 1 as ScanId,
  revision: 1,
  task: { kind: "rescanning", folder: COMICS.id, step: READING },
};

test("hears a scan's state and a list of them as the core sends them", () => {
  expect([oneHeard(HEARD_STATE), allHeard([HEARD_STATE])]).toEqual([
    { kind: "one", state: HEARD_STATE },
    { kind: "all", states: [HEARD_STATE] },
  ]);
});

test.each([null, undefined, 3, "folders", [null], [{ scan: 1 }]])(
  "ignores an event whose payload is not what the core sends: %j",
  (payload) => {
    expect([oneHeard(payload), allHeard(payload)]).toEqual([
      undefined,
      undefined,
    ]);
  },
);

test("tells what it read and heard in turn, once the page may move", async () => {
  const source = new HeldSource();
  const movable = Promise.withResolvers<undefined>();
  const follower = new HeardStates();
  followFolderScans(
    scansOnceMovable(source, async () => {
      await movable.promise;
    }),
    [follower],
  );
  source.listened();
  await settled();
  const read = rescanOf(COMICS, 1, 1, READING);
  const live = rescanOf(MANGA, 2, 1, READING);
  source.answerRead([read]);
  source.told({ kind: "one", state: live });
  await settled();
  const whilePressed = [...follower.heard];

  movable.resolve(undefined);
  await settled();

  expect(whilePressed).toEqual([]);
  expect(follower.heard).toEqual([live, read, live, read]);
});
