import type { CreditRole } from "#lib/ipc/bindings.ts";
import { joinedList } from "#lib/language/joined-list.ts";
import { m } from "#lib/paraglide/messages.js";

export type ShownRole = "story" | "art" | "storyAndArt";

const DRAWS = {
  writer: false,
  penciller: true,
  inker: true,
  colourist: true,
  letterer: false,
  coverArtist: true,
  editor: false,
  translator: false,
} as const satisfies Record<CreditRole, boolean>;

export function shownRole(roles: readonly CreditRole[]): ShownRole | null {
  const tellsTheStory = roles.includes("writer");
  const draws = roles.some((role) => DRAWS[role]);
  if (tellsTheStory) {
    return draws ? "storyAndArt" : "story";
  }
  return draws ? "art" : null;
}

export function sameRoles(
  one: readonly CreditRole[],
  other: readonly CreditRole[],
): boolean {
  const held = new Set(one);
  const otherHeld = new Set(other);
  return (
    held.size === otherHeld.size &&
    [...held].every((role) => otherHeld.has(role))
  );
}

export function roleName(role: ShownRole | null): string {
  switch (role) {
    case "story":
      return m.series_role_story();
    case "art":
      return m.series_role_art();
    case "storyAndArt":
      return m.series_role_story_and_art();
    case null:
      return m.series_detail_by();
  }
}

export type RoleWord =
  "story" | "art" | "colours" | "letters" | "cover" | "editing" | "translation";

export const ROLE_WORD_ORDER: readonly RoleWord[] = [
  "story",
  "art",
  "colours",
  "letters",
  "cover",
  "editing",
  "translation",
];

export function roleWord(role: CreditRole): RoleWord {
  switch (role) {
    case "writer":
      return "story";
    case "penciller":
    case "inker":
      return "art";
    case "colourist":
      return "colours";
    case "letterer":
      return "letters";
    case "coverArtist":
      return "cover";
    case "editor":
      return "editing";
    case "translator":
      return "translation";
  }
}

function wordInList(word: RoleWord): string {
  switch (word) {
    case "story":
      return m.series_role_word_story();
    case "art":
      return m.series_role_word_art();
    case "colours":
      return m.series_role_word_colours();
    case "letters":
      return m.series_role_word_letters();
    case "cover":
      return m.series_role_word_cover();
    case "editing":
      return m.series_role_word_editing();
    case "translation":
      return m.series_role_word_translation();
  }
}

export function roleWords(roles: readonly CreditRole[]): RoleWord[] {
  const held = new Set(roles.map(roleWord));
  return ROLE_WORD_ORDER.filter((word) => held.has(word));
}

function wordAlone(word: RoleWord): string {
  switch (word) {
    case "story":
      return m.series_role_story();
    case "art":
      return m.series_role_art();
    case "colours":
      return m.series_role_colours();
    case "letters":
      return m.series_role_letters();
    case "cover":
      return m.series_role_cover();
    case "editing":
      return m.series_role_editing();
    case "translation":
      return m.series_role_translation();
  }
}

export function roleWordsWording(words: readonly RoleWord[]): string {
  const [first, ...rest] = words;
  return first === undefined
    ? ""
    : joinedList([wordAlone(first), ...rest.map(wordInList)]);
}

export function rolesWording(roles: readonly CreditRole[]): string | null {
  const words = roleWords(roles);
  return words.length === 0 ? null : roleWordsWording(words);
}
