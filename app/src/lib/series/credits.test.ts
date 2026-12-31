import { describe, expect, it } from "vitest";

import type { SeriesCreator } from "#lib/ipc/bindings.ts";

import {
  creatorsByJointWords,
  creatorsByRole,
  creatorsByWord,
  creditsOf,
} from "./credits.ts";

const A: SeriesCreator = {
  name: "Author A",
  roles: ["writer"],
  seriesCount: 1,
};
const B: SeriesCreator = {
  name: "Author B",
  roles: ["writer"],
  seriesCount: 1,
};
const C: SeriesCreator = {
  name: "Author C",
  roles: ["penciller"],
  seriesCount: 1,
};
const D: SeriesCreator = {
  name: "Author D",
  roles: ["penciller"],
  seriesCount: 1,
};

describe("creditsOf", () => {
  it("credits no one when the books name no creator", () => {
    expect(creditsOf([])).toBeUndefined();
  });

  it("credits one creator of story and art by name", () => {
    const creator: SeriesCreator = { ...A, roles: ["writer", "penciller"] };
    expect(creditsOf([creator])).toEqual({
      kind: "by",
      creators: [creator],
      more: 0,
    });
  });

  it("credits the first creator of each role and counts the rest", () => {
    expect(creditsOf([A, B, C, D])).toEqual({
      kind: "roles",
      credits: [
        { role: "story", creator: A },
        { role: "art", creator: C },
      ],
      more: 2,
    });
  });

  it("credits the first two by name when the books give no roles", () => {
    const unroled = [A, B, C, D].map((creator) => ({ ...creator, roles: [] }));

    expect(creditsOf(unroled)).toEqual({
      kind: "by",
      creators: unroled.slice(0, 2),
      more: 2,
    });
  });
});

describe("creatorsByRole", () => {
  it("lists everyone under their role, story before art", () => {
    expect(creatorsByRole([C, A, D, B])).toEqual([
      { role: "story", creators: [A, B] },
      { role: "art", creators: [C, D] },
    ]);
  });

  it("lists a translator alone with the creators of no header role, as a letterer", () => {
    const translator = { ...C, roles: ["translator"] } satisfies SeriesCreator;
    const letterer = { ...D, roles: ["letterer"] } satisfies SeriesCreator;

    expect(creatorsByRole([translator, A, letterer])).toEqual([
      { role: "story", creators: [A] },
      { role: null, creators: [translator, letterer] },
    ]);
  });

  it("lists creators without a role together", () => {
    const creator = { ...A, roles: [] };
    expect(creatorsByRole([creator])).toEqual([
      { role: null, creators: [creator] },
    ]);
  });
});

describe("creatorsByWord", () => {
  const roled = (name: string, roles: SeriesCreator["roles"]) => ({
    name,
    roles,
    seriesCount: 1,
  });

  it("lists everyone under each of their roles, in the edit list's order", () => {
    const both = roled("Author A", ["penciller", "writer"]);
    const editor = roled("Author J", ["editor"]);
    const cover = roled("Author F", ["coverArtist"]);
    const letters = roled("Author E", ["letterer"]);
    const colours = roled("Author D", ["colourist"]);
    const inks = roled("Author K", ["inker"]);
    const translation = roled("Author G", ["translator"]);

    expect(
      creatorsByWord([
        translation,
        editor,
        cover,
        letters,
        colours,
        inks,
        both,
        B,
      ]),
    ).toEqual([
      { word: "story", creators: [both, B] },
      { word: "art", creators: [inks, both] },
      { word: "colours", creators: [colours] },
      { word: "letters", creators: [letters] },
      { word: "cover", creators: [cover] },
      { word: "translation", creators: [translation] },
      { word: "editing", creators: [editor] },
    ]);
  });

  it("lists creators without a role together, last", () => {
    const unroled = roled("Author N", []);

    expect(creatorsByWord([unroled, C])).toEqual([
      { word: "art", creators: [C] },
      { word: null, creators: [unroled] },
    ]);
  });
});

describe("creatorsByJointWords", () => {
  it("names people once for the words they share", () => {
    const both: SeriesCreator = { ...A, roles: ["writer", "penciller"] };

    expect(creatorsByJointWords([both])).toEqual([
      { words: ["story", "art"], creators: [both] },
    ]);
  });

  it("keeps words apart that credit others too", () => {
    const both: SeriesCreator = { ...A, roles: ["writer", "penciller"] };

    expect(creatorsByJointWords([both, C])).toEqual([
      { words: ["story"], creators: [both] },
      { words: ["art"], creators: [both, C] },
    ]);
  });

  it("lists creators without a role last, with no words", () => {
    const unroled: SeriesCreator = { ...B, roles: [] };

    expect(creatorsByJointWords([unroled, A])).toEqual([
      { words: ["story"], creators: [A] },
      { words: [], creators: [unroled] },
    ]);
  });
});
