import type { CreditRole, SeriesPerson } from "#lib/ipc/bindings.ts";

import { type RoleWord, roleWord, roleWords } from "./creator-role.ts";
import { cleanDetailText } from "./detail-text.ts";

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

function storedRole(word: RoleWord): CreditRole {
  switch (word) {
    case "story":
      return "writer";
    case "art":
      return "penciller";
    case "colours":
      return "colourist";
    case "letters":
      return "letterer";
    case "cover":
      return "coverArtist";
    case "editing":
      return "editor";
    case "translation":
      return "translator";
  }
}

export function withPersonAdded(
  people: readonly SeriesPerson[],
  typed: string,
  word: RoleWord,
): readonly SeriesPerson[] {
  const name = cleanDetailText(typed);
  if (name === "") {
    return people;
  }
  const at = people.findIndex(
    (person) => cleanDetailText(person.name) === name,
  );
  const listed = people[at];
  if (listed === undefined) {
    return [...people, { name, roles: [storedRole(word)] }];
  }
  if (roleWords(listed.roles).includes(word)) {
    return people;
  }
  return people.map((person, index) =>
    index === at
      ? { ...person, roles: [...person.roles, storedRole(word)] }
      : person,
  );
}
