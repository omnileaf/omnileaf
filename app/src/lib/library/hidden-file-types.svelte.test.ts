import { expect, test } from "vitest";

import type { commands, FileType } from "#lib/ipc/bindings.ts";

import { CoalescedRescan } from "./coalesced-rescan";
import { HiddenFileTypes } from "./hidden-file-types.svelte";

type Rescanned = Awaited<ReturnType<typeof commands.rescanLibraryFolders>>;

const BOOK = "0190a3e4-0000-8000-8000-000000000001" as Parameters<
  typeof commands.hideFilesLike
>[0];

class FakeCore {
  readonly hidden = new Set<FileType>();
  readonly rescansSaw: FileType[][] = [];
  failsListing = false;
  #held: ((rescanned: Rescanned) => void)[] = [];

  listed(): FileType[] {
    return [...this.hidden].toSorted();
  }

  readonly commands = {
    list: () =>
      Promise.resolve(
        this.failsListing
          ? {
              status: "error" as const,
              error: { code: "internal" as const, message: "unread" },
            }
          : { status: "ok" as const, data: this.listed() },
      ),
    hide: (fileType: FileType) => {
      this.hidden.add(fileType);
      return Promise.resolve({ status: "ok" as const, data: null });
    },
    hideLike: () => {
      this.hidden.add("cbr");
      return Promise.resolve({ status: "ok" as const, data: "cbr" });
    },
    show: (fileType: FileType) => {
      this.hidden.delete(fileType);
      return Promise.resolve({ status: "ok" as const, data: null });
    },
  };

  readonly rescan = (): Promise<Rescanned> => {
    this.rescansSaw.push(this.listed());
    return new Promise((release) => this.#held.push(release));
  };

  async releaseRescan(): Promise<void> {
    this.#held.shift()?.({ status: "ok", data: [] });
    await new Promise((settled) => setTimeout(settled, 0));
  }
}

function hiddenTypesOver(core: FakeCore): HiddenFileTypes {
  return new HiddenFileTypes(
    core.commands,
    new CoalescedRescan(core.rescan, { show: () => undefined }),
  );
}

test("lists the types the core keeps hidden", async () => {
  const core = new FakeCore();
  core.hidden.add("rar");
  core.hidden.add("cbr");
  const hidden = hiddenTypesOver(core);

  await hidden.load();

  expect(hidden.reading).toEqual({ kind: "read", types: ["cbr", "rar"] });
});

test("says it couldn't read the list", async () => {
  const core = new FakeCore();
  core.failsListing = true;
  const hidden = hiddenTypesOver(core);

  await hidden.load();

  expect(hidden.reading).toEqual({ kind: "failed" });
});

test("drops a type shown again and rescans once", async () => {
  const core = new FakeCore();
  core.hidden.add("cbr");
  const hidden = hiddenTypesOver(core);
  await hidden.load();

  await hidden.showAgain("cbr");

  expect(hidden.reading).toEqual({ kind: "read", types: [] });
  expect(core.rescansSaw).toEqual([[]]);
});

test("lists a type hidden again on Undo, wherever it was tapped", async () => {
  const core = new FakeCore();
  core.hidden.add("rar");
  const hidden = hiddenTypesOver(core);
  await hidden.load();
  await hidden.showAgain("rar");

  await hidden.hideAgain("rar");

  expect(hidden.reading).toEqual({ kind: "read", types: ["rar"] });
});

test("lists a type hidden from the problem screen, leaving the rescan for later", async () => {
  const core = new FakeCore();
  const hidden = hiddenTypesOver(core);
  await hidden.load();

  await hidden.hideLike(BOOK);
  await hidden.undoHiding("cbr");
  await hidden.hideLike(BOOK);

  expect(hidden.reading).toEqual({ kind: "read", types: ["cbr"] });
  expect(core.rescansSaw).toEqual([]);
});

test("rescans twice for a show, an Undo and a show in a row, the last seeing the last state", async () => {
  const core = new FakeCore();
  core.hidden.add("cbr");
  core.hidden.add("rar");
  const hidden = hiddenTypesOver(core);
  await hidden.load();

  await hidden.showAgain("cbr");
  await hidden.hideAgain("cbr");
  await hidden.showAgain("cbr");
  await core.releaseRescan();
  await core.releaseRescan();

  expect(core.rescansSaw).toEqual([["rar"], ["rar"]]);
});
