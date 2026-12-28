import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";

import {
  commands,
  type IpcError,
  type LibraryFolder,
} from "#lib/ipc/bindings.ts";
import { leavingToLookFor, ownExcursions } from "#lib/page/own-excursions.ts";

import { askMissingFolders } from "./missing-folders";

const FIRST = "5a4d1e00-0000-4000-8002-000000000002" as LibraryFolder["id"];
const SECOND = "5a4d1e00-0000-4000-8002-000000000003" as LibraryFolder["id"];
const UNREADABLE: IpcError = { code: "internal", message: "no library" };

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

function heard(answers: Record<string, () => unknown>): unknown[] {
  const calls: unknown[] = [];
  mockIPC((command, args) => {
    calls.push(command === "rescan_library_folder" ? [command, args] : command);
    return answers[command]?.();
  });
  return calls;
}

async function settled(): Promise<void> {
  await new Promise((done) => setTimeout(done, 0));
}

function rescanOf(id: LibraryFolder["id"]): unknown {
  return ["rescan_library_folder", { id, kept: "never" }];
}

test("rescans each folder that only waits to be read, asked for after the missing ones", async () => {
  const calls = heard({
    missing_library_folders: () => [],
    waiting_library_folders: () => [FIRST, SECOND],
  });

  const missing = await askMissingFolders();
  await settled();

  expect(missing).toEqual({ status: "ok", data: [] });
  expect(calls).toEqual([
    "missing_library_folders",
    "waiting_library_folders",
    rescanOf(FIRST),
    rescanOf(SECOND),
  ]);
});

test("asks after no waiting folder when the missing ones can't be read", async () => {
  const failed = { status: "error", error: UNREADABLE } as const;
  vi.spyOn(commands, "missingLibraryFolders").mockResolvedValue(failed);
  const calls = heard({});

  const missing = await askMissingFolders();
  await settled();

  expect(missing).toEqual(failed);
  expect(calls).toEqual([]);
});

test("leaves a waiting folder that is being looked for to that", async () => {
  const calls = heard({
    missing_library_folders: () => [],
    waiting_library_folders: () => [FIRST, SECOND],
  });
  const picked = Promise.withResolvers<null>();
  const finding = leavingToLookFor(
    () => picked.promise,
    () => FIRST,
    () => true,
  )();

  await askMissingFolders();
  ownExcursions.hidden();
  picked.resolve(null);
  await finding;
  await settled();
  ownExcursions.returned();

  expect(calls.slice(2)).toEqual([rescanOf(SECOND)]);
});
