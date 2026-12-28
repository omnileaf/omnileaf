import { describe, expect, it } from "vitest";

import { matchedFields, type SearchedSeries } from "./sample-search-match";

const SERIES: SearchedSeries = {
  title: "Harbour Lights",
  tags: ["Sea", "Harbour towns", "Harbour life"],
  people: [
    { name: "Author Harbour", roles: ["penciller", "writer"] },
    { name: "Author Harbour Two", roles: ["translator"] },
  ],
  chapterTitles: [],
};

describe("matchedFields", () => {
  it("names the first two fields holding every phrase, the title, then tags, then people", () => {
    expect(matchedFields(SERIES, "  HARBOUR ")).toEqual([
      { field: "title" },
      { field: "tag", name: "Harbour life" },
    ]);
  });

  it("names a tag before a person and a writer before other roles", () => {
    const untitled = { ...SERIES, title: "Sample Series 01", tags: ["Sea"] };

    expect([
      matchedFields(untitled, "sea"),
      matchedFields(untitled, "author harbour"),
      matchedFields({ ...untitled, tags: ["Sea harbour"] }, "harbour"),
    ]).toEqual([
      [{ field: "tag", name: "Sea" }],
      [
        { field: "person", name: "Author Harbour", role: "writer" },
        { field: "person", name: "Author Harbour Two", role: "translator" },
      ],
      [
        { field: "tag", name: "Sea harbour" },
        { field: "person", name: "Author Harbour", role: "writer" },
      ],
    ]);
  });

  it("names the first chapter whose own title matches after the fields of the series", () => {
    const chapters = {
      title: "Sample Series 01",
      tags: ["Harbour life"],
      people: [],
      chapterTitles: ["Salt and Lanterns", "Gate at Night", "The Night Gate"],
    };
    const second = { ...chapters, chapterTitles: ["Harbour Gate"] };

    expect([
      matchedFields(chapters, "NIGHT gate"),
      matchedFields(second, "harbour"),
      matchedFields({ ...second, title: "Harbour" }, "harbour"),
    ]).toEqual([
      [{ field: "chapterTitle", title: "Gate at Night" }],
      [
        { field: "tag", name: "Harbour life" },
        { field: "chapterTitle", title: "Harbour Gate" },
      ],
      [{ field: "title" }, { field: "tag", name: "Harbour life" }],
    ]);
  });

  it("looks for little words in chapter titles only beside another word", () => {
    const series = {
      title: "Sample Series 01",
      tags: [],
      people: [],
      chapterTitles: ["The War of the Tides"],
    };
    const found = [{ field: "chapterTitle", title: "The War of the Tides" }];

    expect(
      ["the", "THE", "of the", "the, and", "the war", "war"].map((typed) =>
        matchedFields(series, typed),
      ),
    ).toEqual([null, null, null, null, found, found]);
    expect(matchedFields({ ...series, title: "The Harbour" }, "the")).toEqual([
      { field: "title" },
    ]);
  });

  it("looks for the words typed beside a chapter's number, and for no number alone", () => {
    const titled = (title: string) => ({
      title: "Sample Series 01",
      tags: [],
      people: [],
      chapterTitles: [title],
    });

    expect(
      ["Chapter 12: The Long Tide", "The Long Tide"].map((title) =>
        [
          "chapter 12: the long tide",
          "Long Tide, part 2",
          "chapter 12",
          "chapter 12: the",
          "chapter",
        ].map((typed) => matchedFields(titled(title), typed)?.length ?? 0),
      ),
    ).toEqual([
      [1, 1, 0, 0, 0],
      [1, 1, 0, 0, 0],
    ]);
  });

  it("finds a series only when one field holds every phrase", () => {
    expect(matchedFields(SERIES, "lights towns")).toBeNull();
  });

  it("matches only titles for fewer than three characters", () => {
    expect([matchedFields(SERIES, "Li"), matchedFields(SERIES, "se")]).toEqual([
      [{ field: "title" }],
      null,
    ]);
  });

  it("matches every series with no field named when nothing is typed", () => {
    expect(matchedFields(SERIES, "   ")).toEqual([]);
  });
  it("never names a field that holds only some of the typed phrases", () => {
    expect(
      matchedFields(
        {
          title: "Harbour Lights",
          tags: ["Harbour towns"],
          people: [{ name: "Lights Keeper", roles: ["writer"] }],
          chapterTitles: [],
        },
        "harbour lights",
      ),
    ).toEqual([{ field: "title" }]);
  });

  it("matches across letter case beyond ASCII as the engine folds it", () => {
    const series = {
      title: "Sample Series 01",
      tags: ["Rue des ÉCLAIRS", "Große Häfen"],
      people: [],
      chapterTitles: [],
    };

    expect([
      matchedFields(series, "éclairs"),
      matchedFields(series, "GROSSE HÄFEN"),
    ]).toEqual([
      [{ field: "tag", name: "Rue des ÉCLAIRS" }],
      [{ field: "tag", name: "Große Häfen" }],
    ]);
  });
});
