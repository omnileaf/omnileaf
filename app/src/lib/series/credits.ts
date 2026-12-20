import type { SeriesCreator } from "#lib/ipc/bindings.ts";

import {
  ROLE_WORD_ORDER,
  type RoleWord,
  roleWords,
  type ShownRole,
  shownRole,
} from "./creator-role.ts";

export type Credits =
  | {
      readonly kind: "by";
      readonly creators: readonly SeriesCreator[];
      readonly more: number;
    }
  | {
      readonly kind: "roles";
      readonly credits: readonly {
        role: ShownRole;
        creator: SeriesCreator;
      }[];
      readonly more: number;
    };

export interface RoleCredit {
  readonly role: ShownRole | null;
  readonly creators: readonly SeriesCreator[];
}

export interface WordCredit {
  readonly word: RoleWord | null;
  readonly creators: readonly SeriesCreator[];
}

const NAMED_WITHOUT_ROLES = 2;
const ROLE_ORDER: readonly (ShownRole | null)[] = [
  "storyAndArt",
  "story",
  "art",
  null,
];

export function creatorsByRole(
  creators: readonly SeriesCreator[],
): RoleCredit[] {
  return ROLE_ORDER.map((role) => ({
    role,
    creators: creators.filter((creator) => shownRole(creator.roles) === role),
  })).filter((credit) => credit.creators.length > 0);
}

export function creatorsByWord(
  creators: readonly SeriesCreator[],
): WordCredit[] {
  const worded = creators.map((creator) => ({
    creator,
    words: roleWords(creator.roles),
  }));
  return [...ROLE_WORD_ORDER, null]
    .map((word) => ({
      word,
      creators: worded
        .filter(({ words }) =>
          word === null ? words.length === 0 : words.includes(word),
        )
        .map(({ creator }) => creator),
    }))
    .filter((credit) => credit.creators.length > 0);
}

export function creditsOf(
  creators: readonly SeriesCreator[],
): Credits | undefined {
  if (creators.length === 0) {
    return undefined;
  }
  const byRole = creatorsByRole(creators);
  const credits = byRole.flatMap(({ role, creators: [creator] }) =>
    role === null || creator === undefined ? [] : [{ role, creator }],
  );
  const hasRoles = credits.length === byRole.length;
  const isOneRole = credits.length === 1 && credits[0]?.role === "storyAndArt";
  if (!hasRoles || isOneRole) {
    const shown = creators.slice(0, NAMED_WITHOUT_ROLES);
    return {
      kind: "by",
      creators: shown,
      more: creators.length - shown.length,
    };
  }
  return { kind: "roles", credits, more: creators.length - credits.length };
}
