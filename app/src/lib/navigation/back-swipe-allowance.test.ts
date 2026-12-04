import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { BackSwipe, commands } from "#lib/ipc/bindings.ts";

import { backSwipeWatch } from "./back-swipe-allowance.ts";

const CANCELLED: BackSwipe = { kind: "cancelled" };

beforeEach(() => {
  mockIPC(() => null);
});

afterEach(() => {
  vi.restoreAllMocks();
  clearMocks();
});

test("reuses the native channel and only delivers to the newest watcher", async () => {
  const registration = Promise.resolve({ status: "ok", data: null } as const);
  const registered = vi
    .fn<typeof commands.watchBackSwipes>()
    .mockReturnValue(registration);
  const watchBackSwipes = backSwipeWatch(registered);
  const shell = vi.fn();
  const reader = vi.fn();
  const stopShell = watchBackSwipes(shell);
  const channel = registered.mock.calls[0]?.[0];
  await registration;

  channel?.onmessage(CANCELLED);
  expect(shell).toHaveBeenCalledExactlyOnceWith(CANCELLED);

  const stopReader = watchBackSwipes(reader);
  stopShell();
  channel?.onmessage(CANCELLED);
  expect(reader).toHaveBeenCalledExactlyOnceWith(CANCELLED);
  expect(shell).toHaveBeenCalledOnce();

  stopReader();
  channel?.onmessage(CANCELLED);
  expect(reader).toHaveBeenCalledOnce();

  const returnedShell = vi.fn();
  const stopReturnedShell = watchBackSwipes(returnedShell);
  channel?.onmessage(CANCELLED);
  expect(returnedShell).toHaveBeenCalledExactlyOnceWith(CANCELLED);

  const stopLast = watchBackSwipes(vi.fn());
  stopLast();
  channel?.onmessage(CANCELLED);
  expect(returnedShell).toHaveBeenCalledOnce();
  expect(registered).toHaveBeenCalledOnce();
  stopReturnedShell();
});

test("retries a failed registration for the watcher that arrived while it was pending", async () => {
  const first =
    Promise.withResolvers<
      Awaited<ReturnType<typeof commands.watchBackSwipes>>
    >();
  const registered = vi
    .fn<typeof commands.watchBackSwipes>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ status: "ok", data: null });
  const watchBackSwipes = backSwipeWatch(registered);
  const original = vi.fn();
  const replacement = vi.fn();
  const stopOriginal = watchBackSwipes(original);
  const stopReplacement = watchBackSwipes(replacement);
  stopOriginal();
  expect(registered).toHaveBeenCalledOnce();

  first.resolve({
    status: "error",
    error: { code: "internal", message: "the activity is unavailable" },
  });
  await expect.poll(() => registered.mock.calls.length).toBe(2);

  registered.mock.calls[0]?.[0].onmessage(CANCELLED);
  expect(replacement).not.toHaveBeenCalled();
  registered.mock.calls[1]?.[0].onmessage(CANCELLED);
  expect(replacement).toHaveBeenCalledExactlyOnceWith(CANCELLED);
  expect(original).not.toHaveBeenCalled();
  stopReplacement();
});

test("a new watcher can retry after a rejected command and the old owner stops", async () => {
  const failure = new Error("IPC is unavailable");
  const report = vi
    .spyOn(window, "reportError")
    .mockImplementation(() => undefined);
  const registered = vi
    .fn<typeof commands.watchBackSwipes>()
    .mockRejectedValueOnce(failure)
    .mockResolvedValue({ status: "ok", data: null });
  const watchBackSwipes = backSwipeWatch(registered);
  const original = vi.fn();
  const stopOriginal = watchBackSwipes(original);
  stopOriginal();
  await expect.poll(() => report.mock.calls.length).toBe(1);
  expect(report).toHaveBeenCalledExactlyOnceWith(failure);
  expect(registered).toHaveBeenCalledOnce();

  const replacement = vi.fn();
  const stopReplacement = watchBackSwipes(replacement);
  expect(registered).toHaveBeenCalledTimes(2);
  registered.mock.calls[1]?.[0].onmessage(CANCELLED);
  expect(replacement).toHaveBeenCalledExactlyOnceWith(CANCELLED);
  expect(original).not.toHaveBeenCalled();
  stopReplacement();
});
