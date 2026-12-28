import type { BookSection } from "#lib/ipc/bindings.ts";
import {
  type PreferenceStore,
  type StoredEntry,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";
import { isBooksShown, isSortDirection } from "#lib/series/book-listing.ts";

import type { ListingChange } from "./section-listing";

export const LISTING_CHOICES_KEY = "omnileaf.seriesListings";

const BOOK_SECTIONS: readonly BookSection[] = [
  "volumes",
  "chapters",
  "specials",
];

type StoredChoices = Readonly<Record<string, ListingChange>>;

function isBookSection(value: unknown): value is BookSection {
  return BOOK_SECTIONS.some((section) => section === value);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readChange(value: unknown): ListingChange {
  if (!isRecord(value)) {
    return {};
  }
  const { direction, shown, section } = value;
  return {
    ...(typeof direction === "string" && isSortDirection(direction)
      ? { direction }
      : {}),
    ...(typeof shown === "string" && isBooksShown(shown) ? { shown } : {}),
    ...(isBookSection(section) ? { section } : {}),
  };
}

function parsed(text: string | null): unknown {
  if (text === null) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class ListingChoices {
  readonly #stored: StoredPreference;

  constructor(store: PreferenceStore | undefined) {
    this.#stored = new StoredPreference(store, LISTING_CHOICES_KEY);
  }

  of(series: string): ListingChange {
    return this.#all()[series] ?? {};
  }

  keep(series: string, change: ListingChange): void {
    this.#stored.writeIfPossible(this.#with(series, change));
  }

  /** The choices with those `earlier` has and `series` lacks, none when it lacks nothing. */
  lacking(series: string, earlier: string): StoredEntry[] {
    const own = this.of(series);
    const filled = { ...this.of(earlier), ...own };
    return Object.keys(filled).length > Object.keys(own).length
      ? [[LISTING_CHOICES_KEY, this.#with(series, filled)]]
      : [];
  }

  #with(series: string, change: ListingChange): string {
    const kept: StoredChoices = { ...this.#all(), [series]: change };
    return JSON.stringify(kept);
  }

  #all(): StoredChoices {
    const all = parsed(this.#stored.read());
    return isRecord(all)
      ? Object.fromEntries(
          Object.entries(all).map(([series, change]) => [
            series,
            readChange(change),
          ]),
        )
      : {};
  }
}
