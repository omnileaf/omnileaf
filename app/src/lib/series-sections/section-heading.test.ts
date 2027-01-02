import { expect, test } from "vitest";

import type { SeriesSection } from "#lib/ipc/bindings.ts";

import {
  type HeadedSeries,
  numberedSections,
  sectionHeading,
  sectionsInFolder,
  tabHeading,
} from "./section-heading";

const TABBED: HeadedSeries = {
  sections: [
    { section: "volumes", bookCount: 10, readCount: 7 },
    { section: "chapters", bookCount: 6, readCount: 2 },
    { section: "specials", bookCount: 2, readCount: 1 },
  ],
  missingVolumes: [{ first: 5, last: 6 }],
  lastVolume: 12,
  volumesRead: { volumes: 10, read: 7 },
  readCount: 10,
};

const VOLUMES_ONLY: HeadedSeries = {
  sections: [{ section: "volumes", bookCount: 5, readCount: 2 }],
  missingVolumes: [],
  lastVolume: 5,
  volumesRead: { volumes: 5, read: 2 },
  readCount: 2,
};

test("counts a gap's volumes toward the volumes heading and says how many are in the folder", () => {
  expect(sectionHeading("volumes", TABBED)).toEqual({
    title: "12 volumes",
    line: "10 in the folder · 7 read",
  });
});

test("says every volume in the folder is read while the heading still counts the gap", () => {
  expect(
    sectionHeading("volumes", {
      ...TABBED,
      volumesRead: { volumes: 10, read: 10 },
    }),
  ).toEqual({
    title: "12 volumes",
    line: "10 in the folder · 10 read",
  });
});

test("says only how many volumes are read when none is missing", () => {
  expect(sectionHeading("volumes", VOLUMES_ONLY)).toEqual({
    title: "5 volumes",
    line: "2 read",
  });
});

test("counts a volume made of chapters once", () => {
  const filed: HeadedSeries = {
    sections: [
      { section: "volumes", bookCount: 8, readCount: 4 },
      { section: "chapters", bookCount: 2, readCount: 0 },
    ],
    missingVolumes: [],
    lastVolume: 2,
    volumesRead: { volumes: 2, read: 1 },
    readCount: 4,
  };

  expect(sectionHeading("volumes", filed).title).toBe("2 volumes");
});

test("places the chapters after the last volume", () => {
  expect(sectionHeading("chapters", TABBED)).toEqual({
    title: "6 chapters",
    line: "After Volume 12 · 2 read",
  });
});

test("says how many specials are read", () => {
  expect(sectionHeading("specials", TABBED)).toEqual({
    title: "2 specials",
    line: "1 read",
  });
});

test("says how many chapters are read when no volume comes before them", () => {
  const chapters: HeadedSeries = {
    ...TABBED,
    sections: [
      { section: "chapters", bookCount: 6, readCount: 2 },
      { section: "specials", bookCount: 2, readCount: 1 },
    ],
    lastVolume: null,
  };

  expect(sectionHeading("chapters", chapters).line).toBe("2 read");
});

test("counts the volumes tab by number, gap included", () => {
  const counted: readonly SeriesSection[] = numberedSections(TABBED);

  expect(counted).toEqual([
    { section: "volumes", bookCount: 12, readCount: 7 },
    { section: "chapters", bookCount: 6, readCount: 2 },
    { section: "specials", bookCount: 2, readCount: 1 },
  ]);
});

test("counts only the tab's own books over its rows", () => {
  expect(
    tabHeading({ section: "specials", bookCount: 2, readCount: 1 }, TABBED),
  ).toEqual({ title: "2 specials", line: "1 read" });
});

test("counts the volumes its chapters are filed in over an iPad's rows, without the gaps it draws no row for", () => {
  const volumes: SeriesSection = {
    section: "volumes",
    bookCount: 8,
    readCount: 5,
  };
  const filed: HeadedSeries = {
    ...TABBED,
    sections: [volumes],
    volumesRead: { volumes: 2, read: 1 },
  };

  expect(tabHeading(volumes, filed)).toEqual({
    title: "2 volumes",
    line: "1 read",
  });
  expect(sectionsInFolder(filed)).toEqual([{ ...volumes, bookCount: 2 }]);
});
