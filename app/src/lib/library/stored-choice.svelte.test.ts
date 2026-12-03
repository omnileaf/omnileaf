import { expect, type Mock, test, vi } from "vitest";

import {
  DEFAULT_LIBRARY_VIEW,
  type IpcError,
  type LibraryView,
} from "#lib/ipc/bindings.ts";

import { type ChoiceStorage, StoredChoice } from "./stored-choice.svelte";

type ReadLibraryView = ChoiceStorage<LibraryView>["read"];
type StoreLibraryView = ChoiceStorage<LibraryView>["store"];
type ReadResult = Awaited<ReturnType<ReadLibraryView>>;
type StoreResult = Awaited<ReturnType<StoreLibraryView>>;

const STORED: LibraryView = {
  display: "list",
  coversPerRow: { phone: 4, tablet: 6, desktop: 9 },
  fitsCoversToWidth: false,
  stacksSeriesCovers: true,
  groupBy: "none",
  showsCategoryTabs: true,
  showsItemCounts: true,
  showsContinueRow: true,
  onCovers: { ...DEFAULT_LIBRARY_VIEW.onCovers, showsLanguage: true },
};
const COMPACT: LibraryView = { ...STORED, display: "compact" };
const GRID: LibraryView = { ...STORED, display: "grid" };

const FAILURE: IpcError = {
  code: "internal",
  message: "something went wrong inside the app",
};

const STORED_OK: StoreResult = { status: "ok", data: null };

function quiet(): {
  readFailed: Mock<(error: IpcError) => void>;
  notKept: Mock<() => void>;
} {
  return { readFailed: vi.fn(), notKept: vi.fn() };
}

function reading(result: ReadResult): ReadLibraryView {
  return () => Promise.resolve(result);
}

function storing(): StoreLibraryView {
  return () => Promise.resolve(STORED_OK);
}

function heldStore(): {
  store: StoreLibraryView;
  stored: LibraryView[];
  letGo: () => void;
} {
  const stored: LibraryView[] = [];
  const waiting: (() => void)[] = [];
  return {
    stored,
    store: (view) => {
      stored.push(view);
      return new Promise((resolve) => {
        waiting.push(() => {
          resolve(STORED_OK);
        });
      });
    },
    letGo: () => {
      for (const resolve of waiting.splice(0)) {
        resolve();
      }
    },
  };
}

test("draws the view stored on this device once it is read", async () => {
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
  );

  await setting.load();

  expect(setting.reading).toEqual({ kind: "read", value: STORED });
});

test("draws the view a new library starts with and reports why when the stored one can't be read", async () => {
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "error", error: FAILURE }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
  );

  await setting.load();

  expect(setting.reading).toEqual({
    kind: "read",
    value: DEFAULT_LIBRARY_VIEW,
  });
  expect(failures.readFailed).toHaveBeenCalledWith(FAILURE);
});

test("draws a chosen view at once and stores it", async () => {
  const held = heldStore();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: held.store,
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
  );
  await setting.load();

  setting.choose(COMPACT);

  expect(setting.reading).toEqual({ kind: "read", value: COMPACT });
  await vi.waitFor(() => {
    expect(held.stored).toEqual([COMPACT]);
  });
});

test("stores only the last of the views chosen while one is being stored", async () => {
  const held = heldStore();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: held.store,
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
  );
  await setting.load();
  setting.choose(COMPACT);
  setting.choose(STORED);
  setting.choose(GRID);

  held.letGo();

  await vi.waitFor(() => {
    expect(held.stored).toEqual([COMPACT, GRID]);
  });
});

test("says a view it couldn't store was not kept, without reporting it, and goes back to the stored one", async () => {
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: () => Promise.resolve({ status: "error", error: FAILURE }),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
  );
  await setting.load();

  setting.choose(COMPACT);

  await vi.waitFor(() => {
    expect(failures.notKept).toHaveBeenCalledTimes(1);
  });
  expect(failures.readFailed).not.toHaveBeenCalled();
  expect(setting.reading).toEqual({ kind: "read", value: STORED });
});

test("goes back to the last view stored, not the one read at the start", async () => {
  const stores: StoreResult[] = [
    STORED_OK,
    { status: "error", error: FAILURE },
  ];
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: () => Promise.resolve(stores.shift() ?? STORED_OK),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
  );
  await setting.load();
  setting.choose(COMPACT);
  await vi.waitFor(() => {
    expect(stores).toHaveLength(1);
  });

  setting.choose(GRID);

  await vi.waitFor(() => {
    expect(setting.reading).toEqual({ kind: "read", value: COMPACT });
  });
});

test("stays on a newer view chosen while the one before it failed to store", async () => {
  const results: StoreResult[] = [
    { status: "error", error: FAILURE },
    STORED_OK,
  ];
  const waiting: (() => void)[] = [];
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: () =>
        new Promise((resolve) => {
          waiting.push(() => {
            resolve(results.shift() ?? STORED_OK);
          });
        }),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
  );
  await setting.load();
  setting.choose(COMPACT);
  setting.choose(GRID);

  waiting.shift()?.();
  await vi.waitFor(() => {
    expect(failures.notKept).toHaveBeenCalledTimes(1);
  });
  expect(setting.reading).toEqual({ kind: "read", value: GRID });
  await vi.waitFor(() => {
    expect(waiting).toHaveLength(1);
  });
  waiting.shift()?.();

  await vi.waitFor(() => {
    expect(setting.reading).toEqual({ kind: "read", value: GRID });
  });
});

test("keeps a view chosen while the stored one was still being read", async () => {
  let answer: (result: ReadResult) => void = () => undefined;
  const setting = new StoredChoice<LibraryView>(
    {
      read: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
  );
  const loading = setting.load();

  setting.choose(COMPACT);
  answer({ status: "ok", data: STORED });
  await loading;

  expect(setting.reading).toEqual({ kind: "read", value: COMPACT });
});

test("draws the view kept from before at once", () => {
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
    COMPACT,
  );

  expect(setting.reading).toEqual({ kind: "read", value: COMPACT });
});

test("draws the stored view in place of the kept one once read, when they differ", async () => {
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
    COMPACT,
  );

  await setting.load();

  expect(setting.reading).toEqual({ kind: "read", value: STORED });
});

test("goes on drawing the kept view itself when the stored one is the same", async () => {
  const kept = { ...STORED };
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "ok", data: STORED }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
    kept,
  );
  const keptReading = setting.reading;

  await setting.load();

  expect(setting.reading).toBe(keptReading);
});

test("keeps the kept view and reports why when the stored one can't be read", async () => {
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "error", error: FAILURE }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
    COMPACT,
  );

  await setting.load();

  expect(setting.reading).toEqual({ kind: "read", value: COMPACT });
  expect(failures.readFailed).toHaveBeenCalledWith(FAILURE);
});

test("keeps a view chosen over the kept one while the stored one was being read", async () => {
  let answer: (result: ReadResult) => void = () => undefined;
  const setting = new StoredChoice<LibraryView>(
    {
      read: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      store: storing(),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    quiet(),
    COMPACT,
  );
  const loading = setting.load();

  setting.choose(GRID);
  answer({ status: "ok", data: STORED });
  await loading;

  expect(setting.reading).toEqual({ kind: "read", value: GRID });
});

test("goes back to the displayed fallback when a view cannot be read or stored", async () => {
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: reading({ status: "error", error: FAILURE }),
      store: () => Promise.resolve({ status: "error", error: FAILURE }),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
  );
  await setting.load();

  setting.choose(COMPACT);

  await vi.waitFor(() => {
    expect(failures.notKept).toHaveBeenCalledOnce();
  });
  expect(setting.reading).toEqual({
    kind: "read",
    value: DEFAULT_LIBRARY_VIEW,
  });
});

test("goes back to the last saved view after a delayed load returns an older view", async () => {
  const delayed = Promise.withResolvers<ReadResult>();
  const failures = quiet();
  const setting = new StoredChoice<LibraryView>(
    {
      read: () => delayed.promise,
      store: (view) =>
        Promise.resolve(
          view.display === "list"
            ? STORED_OK
            : { status: "error", error: FAILURE },
        ),
      fallback: DEFAULT_LIBRARY_VIEW,
    },
    failures,
    GRID,
  );
  const loading = setting.load();
  setting.choose(STORED);
  await Promise.resolve();
  delayed.resolve({ status: "ok", data: GRID });
  await loading;

  setting.choose(COMPACT);

  await vi.waitFor(() => {
    expect(failures.notKept).toHaveBeenCalledOnce();
  });
  expect(setting.reading).toEqual({ kind: "read", value: STORED });
});
