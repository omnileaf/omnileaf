import { describe, expect, it } from "vitest";

import type { CreditRole } from "#lib/ipc/bindings.ts";

import { sameRoles, type ShownRole, shownRole } from "./creator-role.ts";

const CASES: readonly (readonly [readonly CreditRole[], ShownRole | null])[] = [
  [[], null],
  [["writer"], "story"],
  [["penciller"], "art"],
  [["inker"], "art"],
  [["colourist"], "art"],
  [["coverArtist"], "art"],
  [["letterer"], null],
  [["editor"], null],
  [["letterer", "editor"], null],
  [["writer", "penciller"], "storyAndArt"],
  [["writer", "inker"], "storyAndArt"],
  [["writer", "colourist"], "storyAndArt"],
  [["writer", "coverArtist"], "storyAndArt"],
  [["writer", "letterer"], "story"],
  [["writer", "editor"], "story"],
  [["penciller", "inker", "colourist"], "art"],
  [["letterer", "colourist"], "art"],
  [["editor", "coverArtist"], "art"],
  [["inker", "writer"], "storyAndArt"],
  [
    [
      "writer",
      "penciller",
      "inker",
      "colourist",
      "letterer",
      "coverArtist",
      "editor",
    ],
    "storyAndArt",
  ],
];

describe("shownRole", () => {
  it.each(CASES)("shows %j as %s", (roles, shown) => {
    expect(shownRole(roles)).toBe(shown);
  });
});

describe("sameRoles", () => {
  it.each([
    [["writer", "penciller"], ["penciller", "writer"], true],
    [[], [], true],
    [["writer"], ["writer", "writer"], true],
    [["writer", "writer"], ["writer", "penciller"], false],
    [["writer"], ["penciller"], false],
    [["inker"], ["inker", "colourist"], false],
  ] satisfies [CreditRole[], CreditRole[], boolean][])(
    "compares %j with %j as %s",
    (one, other, same) => {
      expect(sameRoles(one, other)).toBe(same);
    },
  );
});
