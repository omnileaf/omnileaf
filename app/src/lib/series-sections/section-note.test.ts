import { expect, test } from "vitest";

import {
  type NotedSeries,
  sectionNote,
  showsSectionNotes,
} from "./section-note";

const WITH_GAPS: NotedSeries = {
  sections: ["volumes", "chapters", "specials"],
  missingVolumes: [{ first: 5, last: 6 }],
  lastVolume: 12,
};

test("names the missing volumes and says what their gap does", () => {
  expect(sectionNote("volumes", WITH_GAPS, false)).toBe(
    "Volumes 5 and 6 aren’t in the folder. The gap keeps the others in place.",
  );
});

test("names one missing volume on its own", () => {
  const series = { ...WITH_GAPS, missingVolumes: [{ first: 8, last: 8 }] };

  expect(sectionNote("volumes", series, false)).toBe(
    "Volume 8 isn’t in the folder. The gap keeps the others in place.",
  );
});

test("speaks of gaps when the missing volumes fall in several places", () => {
  const series = {
    ...WITH_GAPS,
    missingVolumes: [
      { first: 2, last: 2 },
      { first: 5, last: 6 },
    ],
  };

  expect(sectionNote("volumes", series, false)).toBe(
    "Volumes 2, 5 and 6 aren’t in the folder. The gaps keep the others in place.",
  );
});

const UP_TO_A_DECIMAL: NotedSeries = {
  sections: ["volumes", "chapters"],
  missingVolumes: [
    { first: 2, last: 2 },
    { first: 4, last: 4 },
    { first: 7, last: 9 },
  ],
  lastVolume: 9.5,
};

test("names the volumes missing below a decimal last volume", () => {
  expect(sectionNote("volumes", UP_TO_A_DECIMAL, false)).toBe(
    "Volumes 2, 4 and 7–9 aren’t in the folder. The gaps keep the others in place.",
  );
});

test("names the volumes missing below a lone decimal volume", () => {
  const series = {
    sections: ["volumes"] as const,
    missingVolumes: [{ first: 1, last: 2 }],
    lastVolume: 2.5,
  };

  expect(sectionNote("volumes", series, false)).toBe(
    "Volumes 1 and 2 aren’t in the folder. The gap keeps the others in place.",
  );
});

test("says the chapters come after a decimal last volume", () => {
  expect(sectionNote("chapters", UP_TO_A_DECIMAL, false)).toBe(
    "The chapters after Volume 9.5. A chapter that’s already inside a volume is read there.",
  );
});

test("says nothing over volumes when none is missing", () => {
  expect(
    sectionNote("volumes", { ...WITH_GAPS, missingVolumes: [] }, false),
  ).toBeUndefined();
});

test("says which volume the chapters come after", () => {
  expect(sectionNote("chapters", WITH_GAPS, false)).toBe(
    "The chapters after Volume 12. A chapter that’s already inside a volume is read there.",
  );
});

test("says the chapters come after the last volume when its number is unknown", () => {
  expect(
    sectionNote("chapters", { ...WITH_GAPS, lastVolume: null }, false),
  ).toBe(
    "The chapters after the last volume. A chapter that’s already inside a volume is read there.",
  );
});

test("says nothing over chapters when the series has no volumes", () => {
  expect(
    sectionNote(
      "chapters",
      {
        sections: ["chapters"],
        missingVolumes: [],
        lastVolume: null,
      },
      false,
    ),
  ).toBeUndefined();
});

test("says where the specials come from", () => {
  expect(sectionNote("specials", WITH_GAPS, false)).toBe(
    "Extras from the series’ Specials folder, kept apart from the numbered books.",
  );
});

test("leaves the notes under the tabs out on Android", () => {
  expect(showsSectionNotes("android")).toBe(false);
});

test.each(["ios", "macos", "windows", "linux"] as const)(
  "keeps the notes under the tabs on %s",
  (platform) => {
    expect(showsSectionNotes(platform)).toBe(true);
  },
);

test("counts the missing volumes without their numbers in Screenshot mode", () => {
  const inPlaces = [
    [{ first: 3, last: 3 }],
    [{ first: 5, last: 6 }],
    [
      { first: 2, last: 2 },
      { first: 5, last: 6 },
    ],
  ];

  expect(
    inPlaces.map((missingVolumes) =>
      sectionNote("volumes", { ...WITH_GAPS, missingVolumes }, true),
    ),
  ).toEqual([
    "1 book isn’t in the folder. The gap keeps the others in place.",
    "2 books aren’t in the folder. The gap keeps the others in place.",
    "3 books aren’t in the folder. The gaps keep the others in place.",
  ]);
});

test("only names the missing volumes where no gap holds their place", () => {
  expect(sectionNote("volumes", WITH_GAPS, false, false)).toBe(
    "Volumes 5 and 6 aren’t in the folder.",
  );
  expect(sectionNote("volumes", WITH_GAPS, true, false)).toBe(
    "2 books aren’t in the folder.",
  );
});
