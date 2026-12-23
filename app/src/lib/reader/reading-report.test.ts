import { expect, test, vi } from "vitest";

import type { IpcError } from "#lib/ipc/bindings.ts";

import { type BookId, bookIdIn } from "./opened-book";
import {
  type ReadingCore,
  ReadingReport,
  ReadingReportQueue,
  readingReportsFor,
} from "./reading-report";

type CoreAnswer = Awaited<ReturnType<ReadingCore["shown"]>>;

const HEARD: CoreAnswer = { status: "ok", data: null };
const FAILURE: IpcError = {
  code: "internal",
  message: "something went wrong inside the app",
};

type Heard =
  | readonly ["restored", BookId, number]
  | readonly ["shown", BookId, number]
  | readonly ["turnedPastEnd", BookId]
  | readonly ["closed", BookId];

const BOOK = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");

function bookId(): BookId {
  if (BOOK === undefined) {
    throw new Error("the sample book id has no id's shape");
  }
  return BOOK;
}

function ignoreFailure(): void {
  return;
}

function listeningCore({
  holdsPagesShown = false,
  answerToFirstPageShown = (): Promise<CoreAnswer> => Promise.resolve(HEARD),
} = {}): {
  core: ReadingCore;
  heard: Heard[];
  letThrough: () => void;
} {
  const heard: Heard[] = [];
  const held: (() => void)[] = [];
  let isFirstPageShown = true;
  return {
    heard,
    letThrough: () => held.shift()?.(),
    core: {
      restored: (book, page) => {
        heard.push(["restored", book, page]);
        return Promise.resolve(HEARD);
      },
      shown: (book, page) => {
        heard.push(["shown", book, page]);
        if (holdsPagesShown) {
          return new Promise((resolve) =>
            held.push(() => {
              resolve(HEARD);
            }),
          );
        }
        if (isFirstPageShown) {
          isFirstPageShown = false;
          return answerToFirstPageShown();
        }
        return Promise.resolve(HEARD);
      },
      turnedPastEnd: (book) => {
        heard.push(["turnedPastEnd", book]);
        return Promise.resolve(HEARD);
      },
      closed: (book) => {
        heard.push(["closed", book]);
        return Promise.resolve(HEARD);
      },
    },
  };
}

test("a failed close releases later reports without changing their result", async () => {
  const reply = Promise.withResolvers<CoreAnswer>();
  const queue = new ReadingReportQueue();
  const { core, heard } = listeningCore();
  const onFailure = vi.fn();
  const first = new ReadingReport(
    bookId(),
    { ...core, queue, closed: () => reply.promise },
    onFailure,
  );
  const reopened = new ReadingReport(bookId(), { ...core, queue }, onFailure);
  first.show(0);
  first.close();
  const closing = queue.settled;
  reopened.show(1);

  await expect.poll(() => heard).toEqual([["restored", bookId(), 0]]);
  reply.reject(new Error("close failed"));
  await closing;

  expect(await first.settled).toBe(false);
  expect(await reopened.settled).toBe(true);
  expect(onFailure).toHaveBeenCalledOnce();
  expect(heard.at(-1)).toEqual(["restored", bookId(), 1]);
});

test("a held acknowledgement in one document leaves other documents free to report", async () => {
  const reply = Promise.withResolvers<CoreAnswer>();
  const app = document.implementation.createHTMLDocument();
  const otherApp = document.implementation.createHTMLDocument();
  const { core, heard } = listeningCore();
  const first = new ReadingReport(
    bookId(),
    { ...core, queue: readingReportsFor(app), restored: () => reply.promise },
    ignoreFailure,
  );
  const other = new ReadingReport(
    bookId(),
    { ...core, queue: readingReportsFor(otherApp) },
    ignoreFailure,
  );
  first.show(0);
  first.close();

  try {
    other.show(1);

    expect(await other.settled).toBe(true);
    expect(heard).toEqual([["restored", bookId(), 1]]);
  } finally {
    reply.resolve(HEARD);
    await first.settled;
  }
});

test("reports the first page shown as the one reading was restored to", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);

  report.show(13);

  await expect.poll(() => heard).toEqual([["restored", bookId(), 13]]);
});

test("reopens on the page kept until the reader turns to the last page beside it", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);

  report.show(3, 4);
  report.show(3, 4);
  expect(report.lastPage).toBe(3);
  report.show(1, 1);
  report.show(3, 4);

  await expect
    .poll(() => heard)
    .toEqual([
      ["restored", bookId(), 3],
      ["shown", bookId(), 1],
      ["shown", bookId(), 4],
    ]);
});

test("reports every page shown after the restored one", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);

  report.show(13);
  report.show(14);
  report.show(12);

  await expect
    .poll(() => heard.slice(1))
    .toEqual([
      ["shown", bookId(), 14],
      ["shown", bookId(), 12],
    ]);
});

test("reports a page only once the core has heard the one before, so it hears them in order", async () => {
  const { core, heard, letThrough } = listeningCore({ holdsPagesShown: true });
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);
  report.show(1);
  report.show(2);
  await expect.poll(() => heard.length).toBe(2);

  letThrough();

  await expect.poll(() => heard.at(-1)).toEqual(["shown", bookId(), 2]);
  expect(heard).toHaveLength(3);
});

test("reports the book closed once, and nothing shown after it", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);

  report.close();
  report.close();
  report.show(3);

  await expect
    .poll(() => heard)
    .toEqual([
      ["restored", bookId(), 0],
      ["closed", bookId()],
    ]);
});

test("reports a failure the core answers with, and goes on reporting", async () => {
  const { core, heard } = listeningCore({
    answerToFirstPageShown: () =>
      Promise.resolve({ status: "error", error: FAILURE }),
  });
  const onFailure = vi.fn();
  const report = new ReadingReport(bookId(), core, onFailure);
  report.show(0);
  report.show(1);

  report.show(2);
  report.close();

  await expect.poll(() => heard.at(-1)).toEqual(["closed", bookId()]);
  expect(heard).toHaveLength(4);
  expect(onFailure).toHaveBeenCalledWith(FAILURE);
});

test("reports a report the core rejects, and goes on reporting", async () => {
  const rejected = new Error("the core could not be reached");
  const { core, heard } = listeningCore({
    answerToFirstPageShown: () => Promise.reject(rejected),
  });
  const onFailure = vi.fn();
  const report = new ReadingReport(bookId(), core, onFailure);
  report.show(0);
  report.show(1);

  report.show(2);
  report.close();

  await expect.poll(() => heard.at(-1)).toEqual(["closed", bookId()]);
  expect(heard).toHaveLength(4);
  expect(onFailure).toHaveBeenCalledWith(rejected);
});

test("tells the core the reader turned forward from the last page, after the page it stood on", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(7);

  report.turnedPastEnd(7);

  await vi.waitFor(() => {
    expect(heard).toEqual([
      ["restored", bookId(), 7],
      ["turnedPastEnd", bookId()],
    ]);
  });
});

test("tells the core nothing of turning past the end before restoring or after closing", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);

  report.turnedPastEnd(7);
  report.show(7);
  report.close();
  report.turnedPastEnd(7);

  await vi.waitFor(() => {
    expect(heard).toEqual([
      ["restored", bookId(), 7],
      ["closed", bookId()],
    ]);
  });
});

test("keeps queued progress and closes the session while browsing with progress locked", async () => {
  const { core, heard, letThrough } = listeningCore({ holdsPagesShown: true });
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);
  report.show(1);
  await expect.poll(() => heard).toHaveLength(2);

  report.lockAt(1);
  report.show(7);
  report.turnedPastEnd(7);
  report.close();
  letThrough();

  expect(await report.settled).toBe(true);
  expect(report.hasTurnedPastEnd).toBe(false);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 1],
    ["closed", bookId()],
  ]);
});

test("records the lock page and resumes reporting after returning to it", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);

  report.lockAt(1);
  report.show(7);
  report.unlockAt(1);
  report.show(1);
  report.show(2);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 1],
    ["shown", bookId(), 2],
  ]);
});

test("saves nothing for a last page a change of layout brings into view until the reader turns past it", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(1);

  report.show(1, 2);
  report.lockAt(1, 2);
  report.unlockAt(1);
  report.show(1, 2);
  expect(report.lastPage).toBe(1);
  report.turnedPastEnd(2);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 1],
    ["shown", bookId(), 2],
    ["turnedPastEnd", bookId()],
  ]);
});

test("keeps a book read to its end when a change of layout takes its last page out of view", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);
  report.show(1, 2);

  report.show(1);
  report.show(2);
  expect(report.lastPage).toBe(2);
  report.show(1);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 2],
    ["shown", bookId(), 1],
  ]);
});

test("can return to the anchor in a layout that reports a different visible page", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);

  report.lockAt(5);
  report.show(2);
  report.unlockAt(6);
  report.show(6);
  report.show(4);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 5],
    ["shown", bookId(), 4],
  ]);
});

test("reports an unlocked final spread before telling the core the reader turned past it", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);
  report.lockAt(1);
  report.unlockAt(2);
  report.show(2);

  report.turnedPastEnd(2);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 1],
    ["shown", bookId(), 2],
    ["turnedPastEnd", bookId()],
  ]);
});

test("keeps a returned spread unreported through repeated lock toggles", async () => {
  const { core, heard } = listeningCore();
  const report = new ReadingReport(bookId(), core, ignoreFailure);
  report.show(0);
  report.lockAt(1);
  report.unlockAt(2);
  report.show(2);

  report.lockAt(2);
  report.unlockAt(2);
  report.show(2);

  expect(await report.settled).toBe(true);
  expect(heard).toEqual([
    ["restored", bookId(), 0],
    ["shown", bookId(), 1],
  ]);

  report.show(0);
  report.show(2);
  expect(await report.settled).toBe(true);
  expect(heard.slice(2)).toEqual([
    ["shown", bookId(), 0],
    ["shown", bookId(), 2],
  ]);
});
