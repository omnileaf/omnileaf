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

/** The words one after another that credit the very same people, so a list can name those people once. */
export interface JointCredit {
  readonly words: readonly RoleWord[];
  readonly creators: readonly SeriesCreator[];
}

function nameSamePeople(
  one: readonly SeriesCreator[],
  other: readonly SeriesCreator[],
): boolean {
  return (
    one.length === other.length &&
    one.every((creator, place) => creator === other[place])
  );
}

export function creatorsByJointWords(
  creators: readonly SeriesCreator[],
): JointCredit[] {
  return creatorsByWord(creators).reduce<JointCredit[]>(
    (joint, { word, creators: people }) => {
      const last = joint.at(-1);
      if (word === null) {
        return [...joint, { words: [], creators: people }];
      }
      return last !== undefined && nameSamePeople(last.creators, people)
        ? [...joint.slice(0, -1), { ...last, words: [...last.words, word] }]
        : [...joint, { words: [word], creators: people }];
    },
    [],
  );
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
