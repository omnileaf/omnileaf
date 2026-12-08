import { expect, test, vi } from "vitest";

import type { MissingFolder } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";

import {
  noticeFolderBack,
  noticeFolderStillMissing,
} from "./missing-folder-notices.ts";

const MISSING_SHARE = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-0000000000aa",
    kind: "linked",
    name: "Sample Share Folder",
    location: "sample-share-server › Sample Share Folder",
    isAvailable: false,
  },
  problem: {
    kind: "shareUnreachable",
    share: {
      server: "sample-share-server",
      name: "sample-share-server/Sample Share Folder",
    },
  },
  hiddenSeries: 3,
  isShownAnyway: false,
} as MissingFolder;
const REAL_NAME = /Sample Share Folder|sample-share-server/;

function wordsShownBy(say: (notices: Notices) => void): string {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  say(notices);

  const [notice] = show.mock.calls.at(-1) ?? [];
  return `${notice?.title ?? ""}\n${notice?.body ?? ""}`;
}

test("says a share is back by its stand-ins while names are hidden", () => {
  const words = wordsShownBy((notices) => {
    noticeFolderBack(notices, MISSING_SHARE, true);
  });

  expect(words).toMatch(/Folder \d+/);
  expect(words).not.toMatch(REAL_NAME);
});

test("says a share is still out of reach by its stand-ins while names are hidden", () => {
  const words = wordsShownBy((notices) => {
    noticeFolderStillMissing(notices, MISSING_SHARE, true);
  });

  expect(words).toMatch(/Folder \d+/);
  expect(words).not.toMatch(REAL_NAME);
});

test("says a share is back by its own name while names are shown", () => {
  const words = wordsShownBy((notices) => {
    noticeFolderBack(notices, MISSING_SHARE, false);
  });

  expect(words).toContain("Sample Share Folder");
});

test("runs a folder's back notice into one sentence, as its board draws it", () => {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  noticeFolderBack(notices, MISSING_SHARE, false);

  expect(show.mock.calls.at(-1)?.[0].runsIntoTitle).toBe(true);
});
