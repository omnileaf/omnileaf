import type { ReadingDirection } from "#lib/ipc/bindings.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import { OUTSIDE_LIBRARY_KEY } from "./opened-book.ts";

export type { ReadingDirection };

export type DirectionChoice = "automatic" | ReadingDirection;
export type ReadingModeChoice = DirectionChoice | "longStrip";
export type ReadingMode = "paged" | "longStrip";

export type PageTurn = "next" | "previous";

const KEY_PREFIX = "omnileaf.readingDirection.";
const DETECTED_KEY_PREFIX = "omnileaf.detectedReadingDirection.";
const STRIP_KEY_PREFIX = "omnileaf.detectedStrip.";
const SERIES_FOLDER_MODE_KEY_PREFIX = "omnileaf.readingMode.fromFolder.";
/** What the key starts with that the reading mode chosen for a series is kept under, ending in the series. */
export const CHOSEN_MODE_KEY_PREFIX = KEY_PREFIX;
/** What the keys start with that a series' reading mode is kept under as its folder or its books gave it, the last from the first book opened on. */
export const FOUND_MODE_KEY_PREFIXES: readonly string[] = [
  SERIES_FOLDER_MODE_KEY_PREFIX,
  DETECTED_KEY_PREFIX,
  STRIP_KEY_PREFIX,
];
const NEW_SERIES_KEY = "omnileaf.readingMode.newSeries";
const STORED_STRIP = "strip";
const STORED_PAGED = "paged";
const DEFAULT_DIRECTION: ReadingDirection = "leftToRight";
const BACKWARD: Record<PageTurn, PageTurn> = {
  next: "previous",
  previous: "next",
};

export const DIRECTION_CHOICES: readonly DirectionChoice[] = [
  "automatic",
  "leftToRight",
  "rightToLeft",
];
export const READING_MODE_CHOICES: readonly ReadingModeChoice[] = [
  ...DIRECTION_CHOICES,
  "longStrip",
];

/** What `turn`, as made in a book read left to right, becomes in a book read in `direction`. */
export function inReadingOrder(
  turn: PageTurn,
  direction: ReadingDirection,
): PageTurn {
  return direction === "leftToRight" ? turn : BACKWARD[turn];
}

export function parseReadingModeChoice(
  value: string | null,
): ReadingModeChoice | undefined {
  return READING_MODE_CHOICES.find((choice) => choice === value);
}

function parseDirection(value: string | null): ReadingDirection | undefined {
  return value === "leftToRight" || value === "rightToLeft" ? value : undefined;
}

/** The direction a series' book says it reads in, else the one an earlier book of the series said. */
function detectDirection(
  stored: StoredPreference,
  written: ReadingDirection | null,
): ReadingDirection | undefined {
  if (written === null) {
    return parseDirection(stored.read());
  }
  stored.writeIfPossible(written);
  return written;
}

/** Whether a series' book looks like a long strip, else whether an earlier book of the series did. */
function detectStrip(stored: StoredPreference, seen: boolean | null): boolean {
  if (seen === null) {
    return stored.read() === STORED_STRIP;
  }
  stored.writeIfPossible(seen ? STORED_STRIP : STORED_PAGED);
  return seen;
}

/** The reading mode of every series that none was chosen for, and whose books and folder name none. */
export class NewSeriesReadingMode {
  choice: ReadingModeChoice = $state("automatic");

  readonly #stored: StoredPreference;

  constructor(store: PreferenceStore | undefined) {
    this.#stored = new StoredPreference(store, NEW_SERIES_KEY);
    this.choice = parseReadingModeChoice(this.#stored.read()) ?? "automatic";
  }

  choose(choice: ReadingModeChoice): void {
    this.choice = choice;
    this.#stored.writeIfPossible(choice);
  }
}

/** Which way one series reads, as chosen by hand or left to the app, which goes by its books, then its folder, then the mode for new series. */
export class SeriesReadingDirection {
  #chosen: ReadingModeChoice | undefined = $state();
  #triedChoice: ReadingModeChoice | undefined = $state();

  readonly #stored: StoredPreference;
  readonly #detected: ReadingDirection | undefined;
  readonly #looksLikeStrip: boolean;
  readonly #fromFolder: ReadingModeChoice | undefined;

  readonly newSeries: NewSeriesReadingMode;

  constructor(
    store: PreferenceStore | undefined,
    series: string,
    written: ReadingDirection | null,
    seenAsStrip: boolean | null,
    folderChoice?: ReadingModeChoice,
  ) {
    this.newSeries = new NewSeriesReadingMode(store);
    this.#stored = new StoredPreference(store, `${KEY_PREFIX}${series}`);
    const seenStore = series === OUTSIDE_LIBRARY_KEY ? undefined : store;
    const detectedStrip = new StoredPreference(
      seenStore,
      `${STRIP_KEY_PREFIX}${series}`,
    );
    const inherited = new StoredPreference(
      store,
      `${SERIES_FOLDER_MODE_KEY_PREFIX}${series}`,
    );
    const chosen = this.#stored.read();
    this.#chosen =
      chosen === null
        ? undefined
        : (parseReadingModeChoice(chosen) ?? "automatic");
    const inheritedChoice = parseReadingModeChoice(inherited.read());
    this.#fromFolder =
      inheritedChoice ??
      (detectedStrip.read() === null ? folderChoice : undefined);
    if (
      inheritedChoice === undefined &&
      this.#fromFolder !== undefined &&
      seenAsStrip !== null
    ) {
      inherited.writeIfPossible(this.#fromFolder);
    }
    this.#detected = detectDirection(
      new StoredPreference(seenStore, `${DETECTED_KEY_PREFIX}${series}`),
      written,
    );
    this.#looksLikeStrip = detectStrip(detectedStrip, seenAsStrip);
  }

  /** What was chosen for the series, which is the preset's choice while one is being tried. */
  get choice(): ReadingModeChoice {
    return this.#triedChoice ?? this.#keptChoice;
  }

  get #keptChoice(): ReadingModeChoice {
    return this.#chosen ?? "automatic";
  }

  /** The choice a preset saved now carries, where a series nothing was chosen for brings the mode set for new series unless its books or its folder name one. */
  get presetChoice(): ReadingModeChoice {
    const isNamedForIt =
      this.#saidByBooks !== undefined || this.#fromFolder !== undefined;
    return (
      this.#triedChoice ??
      this.#chosen ??
      (isNamedForIt ? "automatic" : this.newSeries.choice)
    );
  }

  /** What the books decide, where a direction only ever takes the place of another direction and leaves a long strip as it is. */
  get #saidByBooks(): ReadingModeChoice | undefined {
    if (this.#looksLikeStrip) {
      return "longStrip";
    }
    return this.#withoutBooks === "longStrip" ? undefined : this.#detected;
  }

  get #withoutBooks(): ReadingModeChoice {
    return this.#fromFolder ?? this.newSeries.choice;
  }

  /** The mode the series reads in when left to the app, still "automatic" when nothing names one. */
  get #automatic(): ReadingModeChoice {
    return this.#saidByBooks ?? this.#withoutBooks;
  }

  get direction(): ReadingDirection {
    return this.#directionOf(this.choice);
  }

  /** The direction the series reads in once a preset being tried is left. */
  get keptDirection(): ReadingDirection {
    return this.#directionOf(this.#keptChoice);
  }

  /** The direction the series reads in when left to the app, whatever is chosen now. */
  get automaticDirection(): ReadingDirection {
    return this.#directionOf("automatic");
  }

  #directionOf(choice: ReadingModeChoice): ReadingDirection {
    const mode = choice === "automatic" ? this.#automatic : choice;
    return mode === "leftToRight" || mode === "rightToLeft"
      ? mode
      : (this.#detected ?? DEFAULT_DIRECTION);
  }

  get mode(): ReadingMode {
    return this.#modeOf(this.choice);
  }

  /** The mode the series reads in once a preset being tried is left. */
  get keptMode(): ReadingMode {
    return this.#modeOf(this.#keptChoice);
  }

  /** The mode the series reads in when left to the app, whatever is chosen now. */
  get automaticMode(): ReadingMode {
    return this.#modeOf("automatic");
  }

  #modeOf(choice: ReadingModeChoice): ReadingMode {
    const mode = choice === "automatic" ? this.#automatic : choice;
    return mode === "longStrip" ? "longStrip" : "paged";
  }

  /** Whether the app reads the series as a long strip because its pages look like one. */
  get isStripDetected(): boolean {
    return this.choice === "automatic" && this.#looksLikeStrip;
  }

  /** Whether the direction left to the app comes from the series' books, which one inside a long strip chosen for its folder or new series doesn't count as. */
  get isDetected(): boolean {
    return (
      this.choice === "automatic" &&
      this.#saidByBooks !== undefined &&
      this.#detected !== undefined
    );
  }

  choose(choice: ReadingModeChoice): void {
    this.#chosen = choice;
    this.#stored.writeIfPossible(choice);
  }

  tryChoice(choice: ReadingModeChoice | undefined): void {
    this.#triedChoice = choice;
  }
}

/** Which way the reader opens a book of a series, told without keeping for the series what the book says. */
export function directionOfBook(
  series: string,
  written: ReadingDirection | null,
  store: PreferenceStore | undefined = browserPreferenceStore(),
): ReadingDirection {
  const unkept = store && {
    getItem: (key: string) => store.getItem(key),
    setItem: () => undefined,
  };
  return new SeriesReadingDirection(unkept, series, written, null).direction;
}

export function newSeriesReadingMode(): NewSeriesReadingMode {
  return new NewSeriesReadingMode(browserPreferenceStore());
}

export function seriesReadingDirection(
  series: string,
  written: ReadingDirection | null,
  seenAsStrip: boolean | null,
  folderChoice?: ReadingModeChoice,
): SeriesReadingDirection {
  return new SeriesReadingDirection(
    browserPreferenceStore(),
    series,
    written,
    seenAsStrip,
    folderChoice,
  );
}
