import type { BookPlace, OpenedBook } from "#lib/ipc/bindings.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  type StoredEntry,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";
import { ListingChoices } from "#lib/series-sections/listing-choices.ts";

import { OUTSIDE_LIBRARY_KEY } from "./opened-book.ts";
import { readerSettingsLacking } from "./reader-settings.svelte.ts";
import {
  CHOSEN_MODE_KEY_PREFIX,
  FOUND_MODE_KEY_PREFIXES,
} from "./reading-direction.svelte.ts";
import { directionFoundKey, stripFoundKey } from "./seen-once.ts";

interface SeriesOfBook extends Pick<OpenedBook | BookPlace, "isInLibrary"> {
  readonly series: string;
  readonly earlierSeries?: readonly string[];
}

type KeyOf = (series: string) => string;

const TAKEN_OVER_KEY_PREFIX = "omnileaf.seriesTakenOver.";
/** What stands before a series in the note while the reading mode found for it is being copied. */
const MODE_GOING_OVER = "+";
const CHOSEN_MODE_KEY: KeyOf = (series) => `${CHOSEN_MODE_KEY_PREFIX}${series}`;
const FOUND_MODE_KEYS: readonly KeyOf[] = FOUND_MODE_KEY_PREFIXES.map(
  (prefix) => (series) => `${prefix}${series}`,
);

function read(store: PreferenceStore, key: string): string | null {
  return new StoredPreference(store, key).read();
}

function noted(store: PreferenceStore, series: string): string[] {
  const stored = read(store, `${TAKEN_OVER_KEY_PREFIX}${series}`);
  return stored === null ? [] : stored.split(" ");
}

/** The series whose settings `series` already took over. */
function takenOverBy(store: PreferenceStore, series: string): string[] {
  return noted(store, series).filter(
    (note) => !note.startsWith(MODE_GOING_OVER),
  );
}

function noteOf(series: string, notes: Iterable<string>): StoredEntry {
  return [`${TAKEN_OVER_KEY_PREFIX}${series}`, [...notes].join(" ")];
}

function lackingUnder(
  store: PreferenceStore,
  keys: readonly KeyOf[],
  series: string,
  earlier: string,
): StoredEntry[] {
  return keys.flatMap((key): StoredEntry[] => {
    const value = read(store, key(earlier));
    return value === null || read(store, key(series)) !== null
      ? []
      : [[key(series), value]];
  });
}

/** The reading mode the app found for `earlier`, only where `series` has none and was never read, after a note that has a copy cut off half way go on. */
function foundModeLacking(
  store: PreferenceStore,
  series: string,
  earlier: string,
): StoredEntry[] {
  const goingOver = `${MODE_GOING_OVER}${earlier}`;
  const notes = noted(store, series);
  const isGoingOver = notes.includes(goingOver);
  const hasItsOwn = [CHOSEN_MODE_KEY, ...FOUND_MODE_KEYS].some(
    (key) => read(store, key(series)) !== null,
  );
  if (hasItsOwn && !isGoingOver) {
    return [];
  }
  const found = lackingUnder(
    store,
    [...FOUND_MODE_KEYS, stripFoundKey, directionFoundKey],
    series,
    earlier,
  );
  return found.length === 0 || isGoingOver
    ? found
    : [noteOf(series, [...notes, goingOver]), ...found];
}

function lacking(
  store: PreferenceStore,
  series: string,
  earlier: string,
): StoredEntry[] {
  return [
    ...foundModeLacking(store, series, earlier),
    ...lackingUnder(store, [CHOSEN_MODE_KEY], series, earlier),
    ...readerSettingsLacking(store, series, earlier),
    ...new ListingChoices(store).lacking(series, earlier),
  ];
}

function isStored(
  store: PreferenceStore,
  entries: readonly StoredEntry[],
): boolean {
  try {
    for (const [key, value] of entries) {
      store.setItem(key, value);
    }
    return true;
  } catch {
    return false;
  }
}

/** Fills in, once for each of the series whose books `series` took over, what it lacks of the settings kept for that one, which counts as done only once all of it is stored. */
export function takeOverSettings(
  store: PreferenceStore | undefined,
  series: string,
  earlierSeries: readonly string[],
): void {
  if (store === undefined || earlierSeries.length === 0) {
    return;
  }
  const takenOver = new Set(takenOverBy(store, series));
  for (const earlier of earlierSeries) {
    if (earlier === series || takenOver.has(earlier)) {
      continue;
    }
    takenOver.add(earlier);
    for (const before of takenOverBy(store, earlier)) {
      takenOver.add(before);
    }
    const isWhole = isStored(store, [
      ...lacking(store, series, earlier),
      noteOf(series, takenOver),
    ]);
    if (!isWhole) {
      return;
    }
  }
}

/** The key the settings of a book's series are kept by, after that series took over those of the ones before it, and one key apart for a book opened outside the library, whose series is made up. */
export function settingsKeyOf(book: SeriesOfBook | null): string {
  if (book === null || !book.isInLibrary) {
    return OUTSIDE_LIBRARY_KEY;
  }
  takeOverSettings(
    browserPreferenceStore(),
    book.series,
    book.earlierSeries ?? [],
  );
  return book.series;
}
