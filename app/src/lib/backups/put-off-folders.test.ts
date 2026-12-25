import { expect, test } from "vitest";

import type { FolderToLink } from "#lib/ipc/bindings.ts";
import { FolderRemovals } from "#lib/library/folder-removals.ts";
import type { Notice, UndoOffer } from "#lib/notices/notices.ts";

import { PutOffFolders } from "./put-off-folders.svelte.ts";

const SHELF = { name: "Shelf", place: "Internal storage" };
const ATTIC = { name: "Attic", place: "SD card" };

function putOffWith(
  folders: readonly FolderToLink[],
  {
    putOff = true,
    refuses = false,
  }: { putOff?: boolean; refuses?: boolean } = {},
) {
  let asked = [...folders];
  const shown: Notice[] = [];
  const offers: UndoOffer[] = [];
  const removals = new FolderRemovals();
  const open = () =>
    new PutOffFolders(
      {
        foldersToLink: () =>
          Promise.resolve({
            status: "ok",
            data: { restored: true, folders: asked, putOff },
          }),
        giveUpLinkingFolder: (given) => {
          if (refuses) {
            return Promise.resolve({
              status: "error",
              error: { code: "internal", message: "refused" },
            });
          }
          const at = asked.findIndex(({ name }) => name === given.name);
          asked = asked.filter((_, index) => index !== at);
          return Promise.resolve({ status: "ok", data: null });
        },
      },
      () => ({
        show: (notice) => {
          shown.push(notice);
        },
        offerUndo: (offer) => {
          offers.push(offer);
        },
      }),
      removals,
    );
  return { open, shown, offers, removals };
}

test("shows the folders only once linking them was put off", async () => {
  const asked = putOffWith([SHELF, ATTIC], { putOff: false }).open();
  const waiting = putOffWith([SHELF, ATTIC]).open();

  await Promise.all([asked.load(), waiting.load()]);

  expect(asked.shown).toEqual([]);
  expect(waiting.shown).toEqual([SHELF, ATTIC]);
});

test("hides one of two folders named alike until Undo brings it back", async () => {
  const { open, offers } = putOffWith([SHELF, ATTIC, SHELF]);
  const folders = open();
  await folders.load();

  folders.giveUp(SHELF, false);
  const given = folders.shown;
  offers[0]?.undo();

  expect(given).toEqual([ATTIC, SHELF]);
  expect(offers[0]?.title).toBe("Shelf removed");
  expect(folders.shown).toEqual([SHELF, ATTIC, SHELF]);
});

test("keeps a folder given up hidden on a page opened before it is gone for good", async () => {
  const { open, offers, removals } = putOffWith([SHELF, ATTIC]);
  const left = open();
  await left.load();
  left.giveUp(SHELF, false);
  const reopened = open();
  removals.rereadWhenRemoved(() => reopened.load());
  await reopened.load();
  const meanwhile = reopened.shown;

  offers[0]?.commit?.();
  await expect.poll(() => removals.notGivenUp([SHELF])).toEqual([SHELF]);

  expect(meanwhile).toEqual([ATTIC]);
  expect(reopened.shown).toEqual([ATTIC]);
});

test("shows a folder again and says so when giving it up is not saved", async () => {
  const { open, offers, shown } = putOffWith([SHELF], { refuses: true });
  const folders = open();
  await folders.load();

  folders.giveUp(SHELF, false);
  offers[0]?.commit?.();
  await expect.poll(() => shown).toHaveLength(1);

  expect(shown[0]?.title).toBe("Couldn’t remove Shelf. Try again.");
  expect(folders.shown).toEqual([SHELF]);
});
