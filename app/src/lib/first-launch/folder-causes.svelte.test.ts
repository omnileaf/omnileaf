import { expect, test } from "vitest";

import type { LibraryFolder, MissingFolder } from "#lib/ipc/bindings.ts";

import { type AskMissingFolders, FolderCauses } from "./folder-causes.svelte";

type Answer = Awaited<ReturnType<AskMissingFolders>>;

const MANGA = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "/media/Manga",
  isAvailable: false,
} as LibraryFolder;
const DRIVE_OUT: MissingFolder = {
  folder: MANGA,
  problem: { kind: "driveDisconnected" },
  hiddenSeries: null,
  isShownAnyway: false,
};
const FAILED: Answer = {
  status: "error",
  error: { code: "internal", message: "the missing folders were not read" },
};

test("tells the cause the engine names, and that any other folder only waits", async () => {
  const causes = new FolderCauses(() =>
    Promise.resolve({ status: "ok", data: [DRIVE_OUT] }),
  );
  expect(causes.of(MANGA)).toEqual({ kind: "waiting" });

  await causes.load();

  expect(causes.of(MANGA)).toEqual({ kind: "missing", missing: DRIVE_OUT });
  expect(causes.of({ ...MANGA, id: "4" as LibraryFolder["id"] })).toEqual({
    kind: "waiting",
  });
});

test("says a cause is untold when the engine can't be asked", async () => {
  const causes = new FolderCauses(() => Promise.resolve(FAILED));

  await causes.load();

  expect(causes.of(MANGA)).toEqual({ kind: "untold" });
});

test("keeps the newest answer when an older one comes in after it", async () => {
  const older = Promise.withResolvers<Answer>();
  const answers = [
    older.promise,
    Promise.resolve<Answer>({ status: "ok", data: [DRIVE_OUT] }),
  ];
  const causes = new FolderCauses(
    () => answers.shift() ?? Promise.resolve(FAILED),
  );
  const slow = causes.load();
  await causes.load();

  older.resolve({ status: "ok", data: [] });
  await slow;

  expect(causes.of(MANGA)).toEqual({ kind: "missing", missing: DRIVE_OUT });
});
