import type {
  LibraryFilter,
  LibrarySearch,
  SeriesFormat,
} from "#lib/ipc/bindings.ts";
import {
  type FilterCondition,
  NEW_LIBRARY_LISTING,
} from "#lib/library/library-listing.ts";

import { type FilterWords, takeFilterWords } from "./typed-filters";

export const SEARCH_SCOPES = [
  "everything",
  "manga",
  "book",
] as const satisfies readonly (SeriesFormat | "everything")[];

export type SearchScope = (typeof SEARCH_SCOPES)[number];

/** What is searched for, as the field and its chips show it. */
export interface AskedFor {
  readonly text: string;
  readonly conditions: readonly FilterCondition[];
  readonly scope: SearchScope;
}

export class SearchQuery {
  text = $state("");
  conditions: readonly FilterCondition[] = $state([]);
  scope: SearchScope = $state("everything");

  constructor(
    private readonly words: FilterWords,
    private readonly locale: string,
    asked?: AskedFor,
  ) {
    if (asked !== undefined) {
      this.text = asked.text;
      this.conditions = asked.conditions;
      this.scope = asked.scope;
    }
  }

  get asked(): AskedFor {
    return {
      text: this.text,
      conditions: [...this.conditions],
      scope: this.scope,
    };
  }

  get isEmpty(): boolean {
    return this.text.trim() === "" && this.conditions.length === 0;
  }

  get search(): LibrarySearch {
    return { text: this.text.trim(), filter: this.#filter() };
  }

  type(typed: string, caret = typed.length): { text: string; caret: number } {
    const taken = takeFilterWords(typed, this.words, this.locale);
    const removedBeforeCaret = taken.removed.reduce(
      (total, { offset, length }) =>
        total + Math.min(length, Math.max(0, caret - offset)),
      0,
    );
    this.text = taken.text;
    this.conditions = [
      ...this.conditions,
      ...taken.conditions.filter(
        (condition) => !this.conditions.includes(condition),
      ),
    ];
    return { text: taken.text, caret: caret - removedBeforeCaret };
  }

  /** Searches for a word an input method has not finished, leaving any filter word in it until it has. */
  compose(typed: string): void {
    this.text = typed;
  }

  startOver(typed: string): void {
    this.conditions = [];
    this.type(typed);
  }

  toggle(condition: FilterCondition): void {
    this.conditions = this.conditions.includes(condition)
      ? this.conditions.filter((chosen) => chosen !== condition)
      : [...this.conditions, condition];
  }

  narrowTo(scope: SearchScope): void {
    this.scope = scope;
  }

  #filter(): LibraryFilter {
    const inclusion = (condition: FilterCondition) =>
      this.conditions.includes(condition) ? "only" : "any";
    return {
      ...NEW_LIBRARY_LISTING.filter,
      unread: inclusion("unread"),
      started: inclusion("started"),
      finished: inclusion("finished"),
      formats: this.scope === "everything" ? [] : [this.scope],
    };
  }
}
