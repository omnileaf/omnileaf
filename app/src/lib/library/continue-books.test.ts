import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";

import type { HistoryPage } from "#lib/ipc/bindings.ts";

import { ContinueBooks } from "./continue-books";

const PAGE: HistoryPage = { entries: [], next: null };

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

test("starts a list on the first follow and keeps it once the first read finishes", async () => {
  const answer = Promise.withResolvers<HistoryPage>();
  mockIPC(() => answer.promise, { shouldMockEvents: true });
  const row = new ContinueBooks(undefined);
  const start = vi.spyOn(row.books, "start");

  const stop = row.follow();

  try {
    expect(start).toHaveBeenCalledOnce();
    expect(row.kept()).toBeUndefined();

    answer.resolve(PAGE);

    await expect.poll(() => row.kept()).toEqual({ items: [], next: null });
  } finally {
    stop();
  }
});

test("refreshes the same list when it is followed after being hidden", async () => {
  mockIPC(() => PAGE, { shouldMockEvents: true });
  const row = new ContinueBooks(undefined);
  const books = row.books;
  const load = vi.spyOn(books, "load");
  const stop = row.follow();
  await expect.poll(() => books.list.kind).toBe("loaded");
  stop();

  const stopAgain = row.follow();

  expect(row.books).toBe(books);
  expect(load).toHaveBeenCalledOnce();
  stopAgain();
});

test("refreshes a kept list and only listens for changes while followed", async () => {
  mockIPC(() => PAGE, { shouldMockEvents: true });
  const row = new ContinueBooks({ items: [], next: null });
  const load = vi.spyOn(row.books, "load");
  const stop = row.follow();
  expect(load).toHaveBeenCalledOnce();
  await load.mock.results[0]?.value;

  await emit("library-changed");
  expect(load).toHaveBeenCalledTimes(2);
  stop();
  await Promise.resolve();
  await emit("library-changed");

  expect(load).toHaveBeenCalledTimes(2);
});
