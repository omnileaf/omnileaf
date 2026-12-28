import type { Page } from "@playwright/test";

import type { ScanFailure } from "../../src/lib/ipc/bindings.ts";
import {
  type FakeAdded,
  FakeFolderScans,
  type FakeRescanned,
  type ScanReport,
} from "../../src/lib/ipc/fake-folder-scans.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";

const FOLDER_SCAN_CHANGED = "folder-scan-changed";

const SCAN_FAILURES: ReadonlySet<string> = new Set<ScanFailure>([
  "folderUnreadable",
  "folderNotFound",
  "folderAlreadyInLibrary",
  "internal",
]);

let pageTold: Page | undefined;

export const folderScans = new FakeFolderScans(async (state) => {
  if (pageTold === undefined) {
    throw new Error("no page follows the fake folder scans");
  }
  await emitFakeEvent(pageTold, FOLDER_SCAN_CHANGED, state);
});

export async function tellScansReplaced(): Promise<void> {
  if (pageTold === undefined) {
    throw new Error("no page follows the fake folder scans");
  }
  await folderScans.retell();
  await emitFakeEvent(pageTold, "folder-scans-replaced", folderScans.list());
}

export function tellScansTo(page: Page): void {
  pageTold = page;
  folderScans.clear();
}

type Read<Result> = (
  report: ScanReport,
) => Result | ScanFailure | Promise<Result | ScanFailure>;

export function adding(read: Read<FakeAdded>): FakeBackend["addLibraryFolder"] {
  return (kept) =>
    folderScans.add(kept, (report) => failureOf(() => read(report)));
}

export function linking(
  read: (folder: string, report: ScanReport) => ReturnType<Read<FakeAdded>>,
): FakeBackend["linkLibraryFolder"] {
  return (folder, kept) =>
    folderScans.add(kept, (report) => failureOf(() => read(folder, report)));
}

export function rescanning(
  read: (id: string, report: ScanReport) => ReturnType<Read<FakeRescanned>>,
): FakeBackend["rescanLibraryFolder"] {
  return (id, kept) =>
    folderScans.rescan(id, kept, (report) => failureOf(() => read(id, report)));
}

function isScanFailure(code: string): code is ScanFailure {
  return SCAN_FAILURES.has(code);
}

async function failureOf<Result>(
  read: () => Result | ScanFailure | Promise<Result | ScanFailure>,
): Promise<Result | ScanFailure> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof CommandFailure && isScanFailure(error.error.code)) {
      return error.error.code;
    }
    throw error;
  }
}
