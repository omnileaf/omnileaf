import { describe, expect, it } from "vitest";

import type { SeriesCreator } from "#lib/ipc/bindings.ts";

import { creditsOf, creatorsByRole } from "./credits.ts";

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

  it("lists creators without a role together", () => {
    const creator = { ...A, roles: [] };
    expect(creatorsByRole([creator])).toEqual([
      { role: null, creators: [creator] },
    ]);
  });
});
