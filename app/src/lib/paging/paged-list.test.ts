import { expect, test, vi } from "vitest";

import { PagedList, type PageResult } from "./paged-list.svelte";

const PAGE_SIZE = 2;

function numbers(count: number): {
  readonly asked: (number | null)[];
  readonly list: PagedList<number, number>;
} {
  const asked: (number | null)[] = [];
  const list = new PagedList<number, number>((after) => {
    asked.push(after);
    const start = after ?? 0;
    const end = Math.min(start + PAGE_SIZE, count);
    const page: PageResult<number, number> = {
      status: "ok",
      data: {
        items: Array.from({ length: end - start }, (_, index) => start + index),
        next: end < count ? end : null,
      },
    };
    return Promise.resolve(page);
  });
  return { asked, list };
}

test("reads every page left once all of the list is wanted", async () => {
  const { asked, list } = numbers(5);
  await list.load();

  await list.loadAll();

  expect([asked, list.list]).toEqual([
    [null, 2, 4],
    { kind: "loaded", items: [0, 1, 2, 3, 4], isComplete: true },
  ]);
});

test("reads each page once when all of the list is wanted while a page is on its way", async () => {
  const { asked, list } = numbers(5);
  await list.load();

  await Promise.all([list.loadMore(), list.loadAll()]);

  expect(asked).toEqual([null, 2, 4]);
});

function firstOf(items: readonly number[], next: number | null) {
  return vi.fn((): Promise<PageResult<number, number>> =>
    Promise.resolve({ status: "ok", data: { items, next } }),
  );
}

test("shows a new list from the first read it was given, and pages on from there", async () => {
  const { asked, list } = numbers(9);
  await list.load();

  const starting = list.start(firstOf([0, 1, 2, 3, 4], 5));
  const shownMeanwhile = list.list;
  await starting;
  await list.loadMore();

  expect(shownMeanwhile).toMatchObject({ items: [0, 1] });
  expect(asked).toEqual([null, 5]);
  expect(list.list).toMatchObject({ items: [0, 1, 2, 3, 4, 5, 6] });
});

test("reads a list still starting as it was told to again when it is loaded meanwhile", async () => {
  const { asked, list } = numbers(9);
  await list.load();
  const readFirst = firstOf([0, 1, 2, 3, 4, 5, 6], 7);

  await Promise.all([list.start(readFirst), list.load()]);

  expect(readFirst).toHaveBeenCalledTimes(2);
  expect(asked).toEqual([null]);
  expect(list.list).toMatchObject({ items: [0, 1, 2, 3, 4, 5, 6] });
});

test("tells a first read once another has overtaken it, and shows the later one", async () => {
  const { list } = numbers(9);
  const asked: string[] = [];
  const reading =
    (name: string, items: readonly number[]) =>
    async (
      isOvertaken: () => boolean,
    ): Promise<PageResult<number, number> | undefined> => {
      await Promise.resolve();
      if (isOvertaken()) {
        return undefined;
      }
      asked.push(name);
      return { status: "ok", data: { items, next: null } };
    };

  await Promise.all([
    list.start(reading("earlier", [1])),
    list.start(reading("later", [2])),
  ]);

  expect(asked).toEqual(["later"]);
  expect(list.list).toMatchObject({ items: [2] });
});

test("reads an ordinary page again once the list it started has come", async () => {
  const { asked, list } = numbers(9);
  const readFirst = firstOf([0, 1, 2], 3);
  await list.start(readFirst);

  await list.load();

  expect(readFirst).toHaveBeenCalledTimes(1);
  expect(asked).toEqual([null, 2]);
});

test("keeps the list it shows, as one about to be replaced, while another starts", async () => {
  const { list } = numbers(9);
  await list.load();

  const starting = list.start(firstOf([4, 5], null));
  const kept = list.pagesThroughShown(2);
  await starting;

  expect(kept).toEqual({ items: [0, 1], next: null, isReplaced: true });
  expect(list.pagesThroughShown(2)).toEqual({ items: [4, 5], next: null });
});

test("stops reading the rest of a list that can't be read", async () => {
  let calls = 0;
  const list = new PagedList<number, number>(() => {
    calls += 1;
    const page: PageResult<number, number> =
      calls === 1
        ? { status: "ok", data: { items: [0], next: 1 } }
        : {
            status: "error",
            error: {
              code: "internal",
              message: "something went wrong inside the app",
            },
          };
    return Promise.resolve(page);
  });
  await list.load();

  await list.loadAll();

  expect([calls, list.list]).toEqual([2, { kind: "failed" }]);
});

function heldPages(): {
  readonly asked: (number | null)[];
  readonly answer: (index: number, next: number | null) => void;
  readonly list: PagedList<number, number>;
} {
  const asked: (number | null)[] = [];
  const answers: ((page: PageResult<number, number>) => void)[] = [];
  const list = new PagedList<number, number>((after) => {
    asked.push(after);
    return new Promise((resolve) => {
      answers.push(resolve);
    });
  });
  const answer = (index: number, next: number | null) => {
    answers[index]?.({
      status: "ok",
      data: { items: [asked[index] ?? 0], next },
    });
  };
  return { asked, answer, list };
}

test("asks for nothing past the list before once a new list has started", async () => {
  const { asked, answer, list } = heldPages();
  const loaded = list.load();
  answer(0, 1);
  await loaded;

  const started = list.start();
  await list.loadMore();
  answer(1, 2);
  await started;

  expect(asked).toEqual([null, null]);
});

test("reads the next page of a new list though the list before was still reading one", async () => {
  const { asked, answer, list } = heldPages();
  const loaded = list.load();
  answer(0, 1);
  await loaded;
  const olderMore = list.loadMore();
  const started = list.start();
  answer(2, 5);
  await started;

  const newerMore = list.loadMore();
  answer(1, null);
  answer(3, null);
  await Promise.all([olderMore, newerMore]);

  expect(asked).toEqual([null, 1, null, 5]);
});

test("shows the pages kept from before at once and reads on from where they end", async () => {
  const asked: (number | null)[] = [];
  const list = new PagedList<number, number>(
    (after) => {
      asked.push(after);
      return Promise.resolve({
        status: "ok",
        data: { items: [after ?? 0], next: null },
      });
    },
    { items: [0, 1], next: 2 },
  );
  const shownAtOnce = list.list;

  await list.loadMore();

  expect([shownAtOnce, asked, list.list]).toEqual([
    { kind: "loaded", items: [0, 1], isComplete: false },
    [2],
    { kind: "loaded", items: [0, 1, 2], isComplete: true },
  ]);
});

test("keeps the pages from the start through the one holding the last item shown", async () => {
  const { list } = numbers(7);
  await list.load();
  await list.loadMore();
  await list.loadMore();

  const kept = [1, 3, 4, 5].map((shown) => list.pagesThroughShown(shown));

  expect(kept).toEqual([
    { items: [0, 1], next: 2 },
    { items: [0, 1, 2, 3], next: 4 },
    { items: [0, 1, 2, 3], next: 4 },
    { items: [0, 1, 2, 3, 4, 5], next: 6 },
  ]);
});

test("keeps the first page of a list that shows none of its items", async () => {
  const { list } = numbers(5);
  await list.load();
  await list.loadMore();

  expect(list.pagesThroughShown(0)).toEqual({ items: [0, 1], next: 2 });
});

test("keeps a whole list that ends on the page shown", async () => {
  const { list } = numbers(3);
  await list.load();
  await list.loadMore();

  expect(list.pagesThroughShown(3)).toEqual({ items: [0, 1, 2], next: null });
});

test("keeps the pages of a list read again from its start as the pages they were read in", async () => {
  const { list } = numbers(7);
  await list.load();
  await list.loadMore();
  await list.loadMore();

  await list.load();

  expect(list.pagesThroughShown(3)).toEqual({ items: [0, 1, 2, 3], next: 4 });
});

test("keeps the pages read on from a kept list", async () => {
  const { list } = numbers(7);
  await list.load();
  const returned = new PagedList((after: number | null) => {
    const start = after ?? 0;
    return Promise.resolve({
      status: "ok" as const,
      data: { items: [start, start + 1], next: start + 2 },
    });
  }, list.pagesThroughShown(2));

  await returned.loadMore();

  expect(returned.pagesThroughShown(3)).toEqual({
    items: [0, 1, 2, 3],
    next: 4,
  });
});

test("keeps nothing of a list not read yet", () => {
  const { list } = numbers(3);

  expect(list.pagesThroughShown(1)).toBeUndefined();
});

test("keeps nothing of a list started again until its first page answers", async () => {
  const { answer, list } = heldPages();
  const loaded = list.load();
  answer(0, null);
  await loaded;

  const started = list.start();
  const keptWhileStarting = list.pagesThroughShown(1);
  answer(1, null);
  await started;

  expect([keptWhileStarting, list.pagesThroughShown(1)]).toEqual([
    undefined,
    { items: [0], next: null },
  ]);
});

test("shows each page read again over the rest of the old ones, without what has gone", async () => {
  const pages = [
    { items: ["one again", "three again"], next: 1 },
    { items: ["four again", "five again"], next: 2 },
  ].map((data) => ({
    data,
    answer: Promise.withResolvers<PageResult<string, number>>(),
  }));
  const list = new PagedList<string, number>(
    (after) =>
      pages[after ?? 0]?.answer.promise ??
      Promise.resolve({ status: "ok", data: { items: [], next: null } }),
    { items: ["one", "two", "three", "four"], next: 4 },
    { keyOf: (item) => item.split(" ")[0] },
  );
  const answer = async (index: number): Promise<void> => {
    const page = pages[index];
    page?.answer.resolve({ status: "ok", data: page.data });
    await new Promise((settled) => setTimeout(settled));
  };

  const loading = list.load();
  await answer(0);
  const shownMeanwhile = list.list;
  await answer(1);
  await loading;

  expect([shownMeanwhile, list.list]).toEqual([
    {
      kind: "loaded",
      items: ["one again", "three again", "four"],
      isComplete: false,
    },
    {
      kind: "loaded",
      items: ["one again", "three again", "four again", "five again"],
      isComplete: false,
    },
  ]);
});

test("shows the list on its way though it changes meanwhile, and reads it once more for all the changes", async () => {
  const { asked, answer, list } = heldPages();
  const loaded = list.load();

  const changes = [list.load(), list.load(), list.load()];
  answer(0, null);
  await loaded;
  const shown = list.list;
  await expect.poll(() => asked.length).toBe(2);
  answer(1, null);
  await Promise.all(changes);

  expect(shown).toMatchObject({ kind: "loaded", items: [0] });
  expect(asked).toEqual([null, null]);
});

test("reads a changed list again after a new one started meanwhile only if it changed since", async () => {
  const { asked, answer, list } = heldPages();
  const older = list.load();
  const change = list.load();
  const started = list.start();
  answer(0, null);
  await older;
  answer(1, null);
  await Promise.all([change, started]);
  expect(asked).toEqual([null, null]);

  const restarted = list.start();
  const changed = list.load();
  answer(2, null);
  await restarted;
  await expect.poll(() => asked.length).toBe(4);
  answer(3, null);
  await changed;

  expect(asked).toHaveLength(4);
});

test("reads a changed list again after a read that failed", async () => {
  let calls = 0;
  const list = new PagedList<number, number>(() => {
    calls += 1;
    return calls === 1
      ? Promise.reject(new Error("no answer"))
      : Promise.resolve({ status: "ok", data: { items: [4], next: null } });
  });

  const failed = list.load().catch(() => "failed");
  await list.load();

  expect(await failed).toBe("failed");
  expect(list.list).toMatchObject({ items: [4] });
});

test("reads a list of many pages again in one request, and a page of a short one", async () => {
  const pages: (number | null)[] = [];
  const throughs: number[] = [];
  const upTo = (start: number, end: number) => ({
    status: "ok" as const,
    data: {
      items: Array.from({ length: end - start }, (_, index) => start + index),
      next: end,
    },
  });
  const list = new PagedList<number, number>(
    (after) => {
      pages.push(after);
      return Promise.resolve(upTo(after ?? 0, (after ?? 0) + PAGE_SIZE));
    },
    undefined,
    {
      longRead: {
        beyondRows: PAGE_SIZE,
        readThrough: (rows) => {
          throughs.push(rows);
          return Promise.resolve(upTo(0, rows));
        },
      },
    },
  );
  await list.load();
  await list.load();
  await list.loadMore();
  await list.loadMore();

  await list.load();

  expect([pages, throughs]).toEqual([[null, null, 2, 4], [6]]);
  expect(list.list).toMatchObject({ items: [0, 1, 2, 3, 4, 5] });
});

/** A list whose pages answer at once and whose reads of many rows wait to be answered. */
function heldRereads(count: number): {
  readonly rows: number[];
  readonly answer: (reread: number) => void;
  readonly fail: (reread: number) => void;
  readonly list: PagedList<number, number>;
} {
  const rows: number[] = [];
  const answers: ((page: PageResult<number, number>) => void)[] = [];
  const from = (start: number, end: number): PageResult<number, number> => ({
    status: "ok",
    data: {
      items: Array.from(
        { length: Math.min(end, count) - start },
        (_, index) => start + index,
      ),
      next: end < count ? end : null,
    },
  });
  const list = new PagedList<number, number>(
    (after) => Promise.resolve(from(after ?? 0, (after ?? 0) + PAGE_SIZE)),
    undefined,
    {
      longRead: {
        beyondRows: PAGE_SIZE,
        readThrough: (through) => {
          rows.push(through);
          return new Promise((resolve) => {
            answers.push(resolve);
          });
        },
      },
    },
  );
  return {
    rows,
    answer: (reread) => {
      answers[reread]?.(from(0, rows[reread] ?? 0));
    },
    fail: (reread) => {
      answers[reread]?.({
        status: "error",
        error: { code: "internal", message: "database is locked" },
      });
    },
    list,
  };
}

test("keeps the pages read on to while the list was being read again", async () => {
  const { answer, list } = heldRereads(9);
  await list.load();
  await list.loadMore();

  const again = list.load();
  await list.loadMore();
  await list.loadMore();
  answer(0);
  await again;

  expect(list.list).toMatchObject({ items: [0, 1, 2, 3, 4, 5, 6, 7] });
});

test("keeps the rows shown when a read fails while another waits to follow it", async () => {
  const { answer, fail, list } = heldRereads(9);
  await list.load();
  await list.loadMore();

  const failing = list.load();
  const waiting = list.load();
  fail(0);
  await failing;
  const shownMeanwhile = list.list;
  answer(1);
  await waiting;

  expect(shownMeanwhile).toMatchObject({ items: [0, 1, 2, 3] });
  expect(list.list).toMatchObject({ items: [0, 1, 2, 3] });
});

test("reads whole pages again, so a row added to a list read to its end leaves none out", async () => {
  const { rows, answer, list } = heldRereads(5);
  await list.load();
  await list.loadAll();

  const again = list.load();
  answer(0);
  await again;

  expect(rows).toEqual([6]);
  expect(list.list).toMatchObject({ isComplete: true });
});

test("stops reading again at the rows shown though the last of them has gone", async () => {
  const asked: (number | null)[] = [];
  const list = new PagedList<number, number>(
    (after) => {
      asked.push(after);
      const start = after ?? 0;
      return Promise.resolve({
        status: "ok",
        data: { items: [start, start + 1], next: start + 2 },
      });
    },
    { items: [0, 1, 2, 99], next: 4 },
    { keyOf: (item) => item },
  );

  await list.load();

  expect(asked).toEqual([null, 2]);
  expect(list.list).toMatchObject({ items: [0, 1, 2, 3] });
});

test("keeps the items shown until they may move, then shows all read again and read on to meanwhile", async () => {
  const movable = Promise.withResolvers<undefined>();
  const untilMovable = vi.fn(() => movable.promise);
  let first = 0;
  const list = new PagedList<number, number>(
    (after) => {
      const start = after ?? first;
      return Promise.resolve({
        status: "ok",
        data: { items: [start, start + 1], next: start + PAGE_SIZE },
      });
    },
    undefined,
    { untilMovable },
  );
  await list.load();
  const waitedAtFirst = untilMovable.mock.calls.length;
  first = 1;

  const again = list.load();
  await list.loadMore();
  const held = list.list;
  movable.resolve(undefined);
  await again;

  expect(waitedAtFirst).toBe(0);
  expect(held).toMatchObject({ items: [0, 1, 2, 3] });
  expect(list.list).toMatchObject({ items: [1, 2, 3, 4] });
});

test("shows its first items only once they may show, and those read again without asking", async () => {
  const showable = Promise.withResolvers<undefined>();
  const untilShowable = vi.fn(() => showable.promise);
  const list = new PagedList<number, number>(
    () => Promise.resolve({ status: "ok", data: { items: [0], next: null } }),
    undefined,
    { untilShowable },
  );

  const loading = list.load();
  await vi.waitFor(() => {
    expect(untilShowable).toHaveBeenCalled();
  });
  const held = list.list;
  showable.resolve(undefined);
  await loading;
  await list.load();

  expect(held).toEqual({ kind: "loading" });
  expect(list.list).toMatchObject({ items: [0] });
  expect(untilShowable).toHaveBeenCalledTimes(1);
});

test.for([
  [
    "lists nothing",
    { status: "ok", data: { items: [], next: null } },
    "loaded",
  ],
  [
    "can't be read",
    { status: "error", error: { code: "internal", message: "unreadable" } },
    "failed",
  ],
] as const)(
  "says at once that it %s, whatever its items wait for",
  async ([, answer, shown]) => {
    const list = new PagedList<number, number>(
      () => Promise.resolve(answer as PageResult<number, number>),
      undefined,
      { untilShowable: () => new Promise(() => undefined) },
    );

    await list.load();

    expect(list.list.kind).toBe(shown);
  },
);
