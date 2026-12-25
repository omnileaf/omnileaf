import type { CreditRole, SeriesMatch } from "#lib/ipc/bindings.ts";

import { labelKey } from "#lib/library/label-key.ts";

import {
  chapterTitlePhrasesOf,
  phrasesOf,
  wordsBeyondANumber,
} from "./chapter-phrases.ts";
import type { SampleCreator } from "./sample-library.ts";

export const MATCHED_FIELDS_NAMED = 2;

const ROLES_IN_ORDER: readonly CreditRole[] = [
  "writer",
  "penciller",
  "inker",
  "colourist",
  "letterer",
  "coverArtist",
  "editor",
  "translator",
];

export interface SearchedSeries {
  readonly title: string;
  readonly tags: readonly string[];
  readonly people: readonly SampleCreator[];
  /** The titles the files' own details give the chapters, in reading order. */
  readonly chapterTitles: readonly string[];
}

/** Folds letter case as the engine does, so ß meets ss and a ligature its letters, as the search's own words do. */
function holdsEvery(text: string, phrases: readonly string[]): boolean {
  const folded = labelKey(text);
  return phrases.every((phrase) => folded.includes(phrase));
}

function roleRank(role: CreditRole | null): number {
  return role === null ? ROLES_IN_ORDER.length : ROLES_IN_ORDER.indexOf(role);
}

function firstRole(roles: readonly CreditRole[]): CreditRole | null {
  return roles.reduce<CreditRole | null>(
    (first, role) => (roleRank(role) < roleRank(first) ? role : first),
    null,
  );
}

function byName(one: string, other: string): number {
  if (one === other) {
    return 0;
  }
  return one < other ? -1 : 1;
}

function matchedPeople(
  people: readonly SampleCreator[],
  phrases: readonly string[],
): SeriesMatch[] {
  return people
    .filter(({ name }) => holdsEvery(name, phrases))
    .map(({ name, roles }) => ({ name, role: firstRole(roles) }))
    .sort(
      (one, other) =>
        roleRank(one.role) - roleRank(other.role) ||
        byName(one.name, other.name),
    )
    .map(({ name, role }) => ({ field: "person", name, role }));
}

/** The fields of a series the typed words match, by the engine's rule: one field holding every phrase, a chapter's title those beside its number, or a title holding a few characters; `null` when nothing matches. */
export function matchedFields(
  series: SearchedSeries,
  typed: string,
): SeriesMatch[] | null {
  const text = labelKey(typed);
  if (text === "") {
    return [];
  }
  const phrases = phrasesOf(text)?.map(labelKey) ?? null;
  if (phrases === null) {
    return labelKey(series.title).includes(text) ? [{ field: "title" }] : null;
  }
  const tags = [
    ...new Set(series.tags.filter((tag) => holdsEvery(tag, phrases))),
  ].sort(byName);
  const chapterPhrases = chapterTitlePhrasesOf(text)?.map(labelKey) ?? null;
  const chapterTitle =
    chapterPhrases === null
      ? undefined
      : series.chapterTitles.find((title) =>
          holdsEvery(wordsBeyondANumber(title), chapterPhrases),
        );
  const matched: SeriesMatch[] = [
    ...(holdsEvery(series.title, phrases) ? [{ field: "title" as const }] : []),
    ...tags.map((name) => ({ field: "tag" as const, name })),
    ...matchedPeople(series.people, phrases),
    ...(chapterTitle === undefined
      ? []
      : [{ field: "chapterTitle" as const, title: chapterTitle }]),
  ];
  return matched.length === 0 ? null : matched.slice(0, MATCHED_FIELDS_NAMED);
}
