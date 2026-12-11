import type { CreditRole } from "#lib/ipc/bindings.ts";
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
