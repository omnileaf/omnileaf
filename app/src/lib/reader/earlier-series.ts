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
import { SERIES_READING_MODE_KEYS } from "./reading-direction.svelte.ts";
import { directionFoundKey, stripFoundKey } from "./seen-once.ts";

interface SeriesOfBook extends Pick<OpenedBook | BookPlace, "isInLibrary"> {
  readonly series: string;
  readonly earlierSeries?: readonly string[];
}

const TAKEN_OVER_KEY_PREFIX = "omnileaf.seriesTakenOver.";
const KEYS_KEPT_AS_THEY_ARE: readonly ((series: string) => string)[] = [
  ...SERIES_READING_MODE_KEYS.map(
    (prefix) => (series: string) => `${prefix}${series}`,
  ),
  stripFoundKey,
  directionFoundKey,
];

/** The series whose settings `series` already took over. */
function takenOverBy(store: PreferenceStore, series: string): string[] {
  const stored = new StoredPreference(
    store,
    `${TAKEN_OVER_KEY_PREFIX}${series}`,
  ).read();
  return stored === null ? [] : stored.split(" ");
}

function lacking(
  store: PreferenceStore,
  series: string,
  earlier: string,
): StoredEntry[] {
  const keptAsTheyAre = KEYS_KEPT_AS_THEY_ARE.flatMap((key): StoredEntry[] => {
    const value = new StoredPreference(store, key(earlier)).read();
    const isSet = new StoredPreference(store, key(series)).read() !== null;
    return value === null || isSet ? [] : [[key(series), value]];
  });
  return [
    ...keptAsTheyAre,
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
      [`${TAKEN_OVER_KEY_PREFIX}${series}`, [...takenOver].join(" ")],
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
