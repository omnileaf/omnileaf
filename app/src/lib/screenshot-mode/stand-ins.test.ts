import { afterEach, beforeEach, expect, test } from "vitest";

import type { MissingFolder } from "#lib/ipc/bindings.ts";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import {
  categoryStandIn,
  DRAFT_CATEGORY_STAND_IN,
  fileStandIn,
  folderStandIn,
  placeStandIn,
  serverStandIn,
  standInMissingFolder,
  standInName,
  seriesStandIn,
  tagStandIn,
  writerStandIn,
} from "./stand-ins";

const CATEGORY_ID = "0190a3e4-0000-8000-8000-0000000000c1";
const OTHER_CATEGORY_ID = "0190a3e4-0000-8000-8000-0000000000c2";

const SERIES_ID = "8f0e6c3a-2b7d-8c41-9a5e-3d1f0b7c2e64";

const KEPT = {
  series: [{ name: SERIES_ID, number: 6 }],
  people: [{ name: "Author A", number: 3 }],
  folders: [
    { name: "Sample Library", number: 7 },
    { name: "media", number: 2 },
    { name: "Sample Comics", number: 5 },
    { name: "Sample Drive", number: 1 },
    { name: "C:", number: 9 },
    { name: "Users", number: 10 },
    { name: "sample", number: 11 },
    { name: "Comics", number: 12 },
    { name: "Sample Share Folder", number: 4 },
    { name: "sample-server", number: 6 },
  ],
  files: [
    { name: "Sample Series 01 v02.cbr", number: 8 },
    { name: "Sample Series 01 v02", number: 1 },
  ],
  tags: [
    { name: "Sample Tag A", number: 2 },
    { name: "Sample Tag B", number: 1 },
  ],
  categories: [
    { name: CATEGORY_ID, number: 4 },
    { name: OTHER_CATEGORY_ID, number: 1 },
  ],
  servers: [{ name: "sample-server", number: 2 }],
};

beforeEach(() => {
  keepStandIns(KEPT);
});

afterEach(forgetStandIns);

test("names a series by its stand-in number, with at least two digits", () => {
  expect(standInName("series", 4)).toBe("Series 04");
});

test("keeps every digit of a larger number", () => {
  expect(standInName("series", 1234)).toBe("Series 1234");
});

test("names a folder by the number the library keeps for its name", () => {
  expect([
    folderStandIn("Sample Library"),
    folderStandIn("Sample Library"),
  ]).toEqual(["Folder 07", "Folder 07"]);
});

test("names a file by the number the library keeps, with nothing of its name, not even its extension", () => {
  expect([
    fileStandIn("Sample Series 01 v02.cbr"),
    fileStandIn("Sample Series 01 v02"),
  ]).toEqual(["File 08", "File 01"]);
});

test("names a series by the number the library keeps for its id", () => {
  expect(seriesStandIn(SERIES_ID)).toBe("Series 06");
});

test("names a writer by the number the library keeps for the person", () => {
  expect(writerStandIn("Author A")).toBe("Writer 03");
});

test("names a category by the number the library keeps for its id", () => {
  expect([
    categoryStandIn(CATEGORY_ID),
    categoryStandIn(OTHER_CATEGORY_ID),
  ]).toEqual(["Category 04", "Category 01"]);
});

test("names a category made but not saved yet by its word alone", () => {
  expect(DRAFT_CATEGORY_STAND_IN("Sample Category B")).toBe("Category");
});

test("names a server by the number the library keeps for it", () => {
  expect(serverStandIn("sample-server")).toBe("Server 02");
});

test("names a tag by the number the library keeps for its name, wherever it is listed", () => {
  expect([tagStandIn("Sample Tag A"), tagStandIn("Sample Tag B")]).toEqual([
    "Tag 2",
    "Tag 1",
  ]);
});

test("shows a name the library has not numbered yet by its word alone, never a number of its own", () => {
  expect([
    seriesStandIn("0190a3e4-0000-8000-8000-0000000000ff"),
    writerStandIn("Author B"),
    folderStandIn("Sample Folder"),
    fileStandIn("Sample Series 02 v01.cbz"),
    tagStandIn("Sample Tag C"),
    categoryStandIn("0190a3e4-0000-8000-8000-0000000000c3"),
    serverStandIn("other-sample-server"),
  ]).toEqual([
    "Series",
    "Writer",
    "Folder",
    "File",
    "Tag",
    "Category",
    "Server",
  ]);
});

test("names each folder along a place by its stand-in, keeping the separators", () => {
  expect(placeStandIn("/media/Sample Comics")).toBe("/Folder 02/Folder 05");
});

test("keeps the separators of a place written the way a file manager shows it", () => {
  expect(placeStandIn("Sample Drive › Sample Comics")).toBe(
    "Folder 01 › Folder 05",
  );
});

test("names each folder along a Windows place by its stand-in", () => {
  expect(placeStandIn(String.raw`C:\Users\sample\Comics`)).toBe(
    String.raw`Folder 09\Folder 10\Folder 11\Folder 12`,
  );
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
