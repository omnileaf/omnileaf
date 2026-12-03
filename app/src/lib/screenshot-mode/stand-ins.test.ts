import { expect, test } from "vitest";

import type { MissingFolder } from "#lib/ipc/bindings.ts";

import {
  categoryStandIn,
  fileStandIn,
  folderStandIn,
  placeStandIn,
  serverStandIn,
  standInMissingFolder,
  standInName,
  standInNumberFor,
  tagStandIn,
  tagStandIns,
  writerStandIn,
} from "./stand-ins";

test("names a series by its stand-in number, with at least two digits", () => {
  expect(standInName("series", 4)).toBe("Series 04");
});

test("keeps every digit of a larger number", () => {
  expect(standInName("series", 1234)).toBe("Series 1234");
});

const SERIES_ID = "8f0e6c3a-2b7d-8c41-9a5e-3d1f0b7c2e64";
const PINNED_NUMBER = 949;
const LARGEST_STAND_IN_NUMBER = 999;
const SAMPLE_IDS = Array.from(
  { length: 100 },
  (_, index) =>
    `0190a3e4-0000-8000-8000-${String(index + 1).padStart(12, "0")}`,
);

test("gives the same id the same stand-in number every time", () => {
  expect(standInNumberFor(SERIES_ID)).toBe(standInNumberFor(SERIES_ID));
});

test("keeps every stand-in number between 1 and 999", () => {
  const numbers = SAMPLE_IDS.map(standInNumberFor);

  expect(numbers.every((number) => number >= 1)).toBe(true);
  expect(numbers.every((number) => number <= LARGEST_STAND_IN_NUMBER)).toBe(
    true,
  );
});

test("spreads ids that differ in one digit across the numbers", () => {
  const distinct = new Set(SAMPLE_IDS.map(standInNumberFor));

  expect(distinct.size).toBeGreaterThan(90);
});

test("pins one id's stand-in number so it holds across releases", () => {
  expect(standInNumberFor(SERIES_ID)).toBe(PINNED_NUMBER);
});

test("names a folder by a number drawn from its name, so it keeps it on every screen", () => {
  expect([
    folderStandIn("Sample Library"),
    folderStandIn("Sample Library"),
  ]).toEqual(["Folder 571", "Folder 571"]);
});

test("names a file by a stand-in number, keeping its extension", () => {
  expect(fileStandIn("Sample Series 01 v02.cbr")).toMatch(
    /^File \d{2,3}\.cbr$/,
  );
});

test("gives the same file name the same stand-in every time", () => {
  expect(fileStandIn("Sample Series 01 v02.cbz")).toBe(
    fileStandIn("Sample Series 01 v02.cbz"),
  );
});

test("names a file without an extension by its stand-in alone", () => {
  expect(fileStandIn("Sample Series 01 v02")).toMatch(/^File \d{2,3}$/);
});

test("names a writer by a number drawn from their name, so they keep it on every screen", () => {
  const first = writerStandIn("Author A");

  expect(first).toMatch(/^Writer \d{2,3}$/);
  expect(writerStandIn("Author A")).toBe(first);
});

const CATEGORY_ID = "0190a3e4-0000-8000-8000-0000000000c1";
const OTHER_CATEGORY_ID = "0190a3e4-0000-8000-8000-0000000000c2";

test("names a category by a number drawn from its id, so it keeps it on every screen", () => {
  const first = categoryStandIn(CATEGORY_ID);

  expect(first).toMatch(/^Category \d{2,3}$/);
  expect(categoryStandIn(CATEGORY_ID)).toBe(first);
});

test("gives two categories different stand-ins", () => {
  expect(categoryStandIn(CATEGORY_ID)).not.toBe(
    categoryStandIn(OTHER_CATEGORY_ID),
  );
});

test("never names a category by its own id", () => {
  expect(categoryStandIn("Category 12")).not.toBe("Category 12");
});

test("names a server by a number drawn from its name, so it keeps it on every screen", () => {
  const first = serverStandIn("sample-server");

  expect(first).toMatch(/^Server \d{2,3}$/);
  expect(serverStandIn("sample-server")).toBe(first);
  expect(serverStandIn("other-sample-server")).not.toBe(first);
});

test("never names a server by its own name", () => {
  expect(serverStandIn("Server 12")).not.toBe("Server 12");
});

test("names each folder along a place by its stand-in, keeping the separators", () => {
  expect(placeStandIn("/media/Sample Comics")).toBe(
    `/${folderStandIn("media")}/${folderStandIn("Sample Comics")}`,
  );
});

test("keeps the separators of a place written the way a file manager shows it", () => {
  expect(placeStandIn("Sample Drive › Sample Comics")).toBe(
    `${folderStandIn("Sample Drive")} › ${folderStandIn("Sample Comics")}`,
  );
});

test("names each folder along a Windows place by its stand-in", () => {
  expect(placeStandIn(String.raw`C:\Users\sample\Comics`)).toBe(
    [
      folderStandIn("C:"),
      folderStandIn("Users"),
      folderStandIn("sample"),
      folderStandIn("Comics"),
    ].join("\\"),
  );
});

test("names a tag by where it sits in its list", () => {
  expect([tagStandIn(0), tagStandIn(1)]).toEqual(["Tag 1", "Tag 2"]);
});

const MISSING_SHARE = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-0000000000aa",
    kind: "linked",
    name: "Sample Share Folder",
    location: "sample-server › Sample Share Folder",
    isAvailable: false,
  },
  problem: {
    kind: "shareUnreachable",
    share: {
      server: "sample-server",
      name: "sample-server/Sample Share Folder",
    },
  },
  hiddenSeries: 3,
  isShownAnyway: false,
} as MissingFolder;

test("names a missing folder, where it was and its share by their stand-ins, keeping the folder's id", () => {
  expect(standInMissingFolder(MISSING_SHARE)).toEqual({
    ...MISSING_SHARE,
    folder: {
      ...MISSING_SHARE.folder,
      name: folderStandIn("Sample Share Folder"),
      location: placeStandIn("sample-server › Sample Share Folder"),
    },
    problem: {
      kind: "shareUnreachable",
      share: {
        server: serverStandIn("sample-server"),
        name: placeStandIn("sample-server/Sample Share Folder"),
      },
    },
  });
});

test("names a missing folder off any share by its stand-in", () => {
  const missing = {
    ...MISSING_SHARE,
    problem: { kind: "missing" },
  } as MissingFolder;

  expect(standInMissingFolder(missing).problem).toEqual({ kind: "missing" });
  expect(standInMissingFolder(missing).folder.name).toBe(
    folderStandIn("Sample Share Folder"),
  );
});

test("names each tag in a list by where it sits in that list", () => {
  const nameOf = tagStandIns(["Sample Tag A", "Sample Tag B"]);

  expect([nameOf("Sample Tag A"), nameOf("Sample Tag B")]).toEqual([
    "Tag 1",
    "Tag 2",
  ]);
});

test("never names a tag missing from the list by its own name", () => {
  const nameOf = tagStandIns(["Sample Tag A"]);

  expect(nameOf("Sample Tag C")).toMatch(/^Tag \d+$/);
});

test("keeps a tag listed twice at its first place", () => {
  const nameOf = tagStandIns(["Sample Tag A", "Sample Tag B", "Sample Tag A"]);

  expect([nameOf("Sample Tag A"), nameOf("Sample Tag B")]).toEqual([
    "Tag 1",
    "Tag 2",
  ]);
});
