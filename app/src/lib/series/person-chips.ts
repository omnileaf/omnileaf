import type { SeriesPerson } from "#lib/ipc/bindings.ts";

import { type RoleWord, roleWord, roleWords } from "./creator-role.ts";

export interface PersonChip {
  readonly at: number;
  readonly name: string;
  readonly word: RoleWord | null;
}

export function personChips(people: readonly SeriesPerson[]): PersonChip[] {
  return people.flatMap(({ name, roles }, at): PersonChip[] => {
    const words = roleWords(roles);
    return words.length === 0
      ? [{ at, name, word: null }]
      : words.map((word) => ({ at, name, word }));
  });
}

export function withoutChip(
  people: readonly SeriesPerson[],
  { at, word }: PersonChip,
): SeriesPerson[] {
  return people.flatMap((person, index) => {
    if (index !== at) {
      return [person];
    }
    const roles = person.roles.filter((role) => roleWord(role) !== word);
    return word === null || roles.length === 0 ? [] : [{ ...person, roles }];
  });
}
