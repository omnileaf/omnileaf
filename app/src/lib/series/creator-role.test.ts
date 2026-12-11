import { afterEach, describe, expect, it } from "vitest";

import type { CreditRole } from "#lib/ipc/bindings.ts";

import { getLocale, overwriteGetLocale } from "#lib/paraglide/runtime.js";

import {
  roleWords,
  rolesWording,
  sameRoles,
  type ShownRole,
  shownRole,
} from "./creator-role.ts";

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
  [["translator"], null],
  [["letterer", "translator"], null],
  [["writer", "translator"], "story"],
  [["translator", "inker"], "art"],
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
      "translator",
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

describe("roleWords", () => {
  it.each([
    [[], []],
    [["writer"], ["story"]],
    [["penciller"], ["art"]],
    [["inker"], ["art"]],
    [["colourist"], ["colours"]],
    [["letterer"], ["letters"]],
    [["coverArtist"], ["cover"]],
    [["editor"], ["editing"]],
    [["translator"], ["translation"]],
    [["penciller", "inker"], ["art"]],
    [
      [
        "translator",
        "editor",
        "letterer",
        "colourist",
        "coverArtist",
        "penciller",
        "writer",
      ],
      ["story", "art", "colours", "letters", "cover", "editing", "translation"],
    ],
  ] satisfies [CreditRole[], string[]][])("words %j as %j", (roles, words) => {
    expect(roleWords(roles)).toEqual(words);
  });
});

describe("rolesWording", () => {
  const appLocale = getLocale;

  afterEach(() => {
    overwriteGetLocale(appLocale);
  });

  it.each([
    [["writer"], "Story"],
    [["penciller"], "Art"],
    [["inker"], "Art"],
    [["colourist"], "Colours"],
    [["letterer"], "Letters"],
    [["coverArtist"], "Cover"],
    [["editor"], "Editing"],
    [["translator"], "Translation"],
    [["writer", "penciller"], "Story and art"],
    [["translator", "writer"], "Story and translation"],
    [["letterer", "colourist"], "Colours and letters"],
    [["inker", "penciller", "writer"], "Story and art"],
    [
      ["writer", "inker", "colourist", "editor"],
      "Story, art, colours and editing",
    ],
  ] satisfies [CreditRole[], string][])("words %j as %s", (roles, wording) => {
    overwriteGetLocale(() => "en");

    expect(rolesWording(roles)).toBe(wording);
  });

  it("takes a word's capital from its own message, not from a case change", () => {
    overwriteGetLocale(() => "en-XA");

    expect([
      rolesWording(["writer"]),
      rolesWording(["writer", "penciller"]),
    ]).toEqual(["⟦Šţöŕý··⟧", "⟦Šţöŕý··⟧ and ⟦áŕţ··⟧"]);
  });

  it("words no role as nothing", () => {
    expect(rolesWording([])).toBeNull();
  });
});
