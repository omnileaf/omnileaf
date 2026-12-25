import { afterEach, describe, expect, it } from "vitest";

import type { ReadingPlace, SeriesMatch } from "#lib/ipc/bindings.ts";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import {
  countAndPlace,
  type LineRun,
  matchedLine,
  resultName,
} from "./result-lines";

afterEach(forgetStandIns);

const TAG: SeriesMatch = { field: "tag", name: "Harbour life" };
const WRITER: SeriesMatch = {
  field: "person",
  name: "Author Harbour",
  role: "writer",
};
const CHAPTER_TITLE: SeriesMatch = {
  field: "chapterTitle",
  title: "Harbour Gate at Night",
};
const PLACE = {
  book: "book-3",
  position: 3,
  title: "Sample Series 04 v03",
  kind: "volume",
  numbers: { first: 3, last: 3 },
  page: 14,
} as unknown as ReadingPlace;

function shown(line: readonly LineRun[]): string {
  return line
    .flatMap(({ parts }) => parts)
    .map(({ text, isMatch }) => (isMatch ? `[${text}]` : text))
    .join("");
}

describe("matchedLine", () => {
  it("names each field the words matched and marks the words", () => {
    expect([
      shown(matchedLine([{ field: "title" }], "harbour", false)),
      shown(matchedLine([TAG], "harbour", false)),
      shown(matchedLine([TAG, WRITER], "harbour", false)),
      shown(matchedLine([CHAPTER_TITLE], "gate", false)),
      shown(matchedLine([TAG, CHAPTER_TITLE], "harbour", false)),
      shown(
        matchedLine(
          [{ field: "person", name: "Author A", role: null }],
          "author",
          false,
        ),
      ),
    ]).toEqual([
      "Title",
      "Tag: [Harbour] life",
      "Tag: [Harbour] life · Writer: Author [Harbour]",
      "Chapter title: Harbour [Gate] at Night",
      "Tag: [Harbour] life · Chapter title: [Harbour] Gate at Night",
      "Creator: [Author] A",
    ]);
  });

  it("sets each name out of the library apart whole, whatever was marked in it", () => {
    const names = matchedLine([TAG, WRITER], "harbour", false)
      .filter(({ isName }) => isName)
      .map((run) => shown([run]));

    expect(names).toEqual(["[Harbour] life", "Author [Harbour]"]);
  });

  it("says nothing for a search with no words", () => {
    expect(matchedLine([], "", false)).toEqual([]);
  });

  it("names stand-ins in Screenshot mode, so no real tag or person shows", () => {
    keepStandIns({
      tags: [{ name: "Harbour life", number: 3 }],
      people: [{ name: "Author Harbour", number: 5 }],
    });

    const line = shown(matchedLine([TAG, WRITER], "harbour", true));

    expect(line).toBe("Tag: Tag 3 · Writer: Writer 05");
  });

  it("leaves a chapter's title out in Screenshot mode, saying only that one matched", () => {
    expect(shown(matchedLine([CHAPTER_TITLE], "harbour", true))).toBe(
      "Chapter title",
    );
  });
});

describe("countAndPlace", () => {
  it("adds where reading stands, named as the series page names the book", () => {
    expect([
      countAndPlace("8 volumes", PLACE, true, false),
      countAndPlace("8 volumes", PLACE, false, false),
      countAndPlace("8 volumes", null, true, false),
      countAndPlace("8 volumes", PLACE, true, true),
    ]).toEqual([
      "8 volumes · Volume 3, page 14",
      "8 volumes",
      "8 volumes",
      "8 volumes · Book 3, page 14",
    ]);
  });
});

describe("resultName", () => {
  it("reads the title, where it matched and the count once, in that order", () => {
    expect([
      resultName(
        "Sample Series 01",
        { matched: [TAG, WRITER] },
        "12 volumes",
        "harbour",
        false,
      ),
      resultName(
        "Sample Series 04",
        { matched: [CHAPTER_TITLE] },
        "8 volumes",
        "harbour",
        false,
      ),
      resultName("Sample Series 01", { matched: [] }, "12 volumes", "", false),
    ]).toEqual([
      "Sample Series 01, Tag: Harbour life · Writer: Author Harbour, 12 volumes",
      "Sample Series 04, Chapter title: Harbour Gate at Night, 8 volumes",
      "Sample Series 01, 12 volumes",
    ]);
  });
});
