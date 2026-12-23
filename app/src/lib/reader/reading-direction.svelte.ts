import type { ReadingDirection } from "#lib/ipc/bindings.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import {
  rememberPageTurnBeforeReaderHistory,
  type SettingsScope,
} from "./reader-settings.svelte.ts";

export type { ReadingDirection };

export type DirectionChoice = "automatic" | ReadingDirection;
export type ReadingModeChoice = DirectionChoice | "longStrip";
export type ReadingMode = "paged" | "longStrip";

export type PageTurn = "next" | "previous";

const KEY_PREFIX = "omnileaf.readingDirection.";
const DETECTED_KEY_PREFIX = "omnileaf.detectedReadingDirection.";
const STRIP_KEY_PREFIX = "omnileaf.detectedStrip.";
const SERIES_FOLDER_MODE_KEY_PREFIX = "omnileaf.readingMode.fromFolder.";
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

/** Which way one series reads, as chosen by hand or left to the app, which goes by what its books say. */
export class SeriesReadingDirection {
  #choice: ReadingModeChoice = $state("automatic");
  #triedChoice: ReadingModeChoice | undefined = $state();

  readonly #store: PreferenceStore | undefined;
  readonly #stored: StoredPreference;
  readonly #detected: ReadingDirection | undefined;
  readonly #looksLikeStrip: boolean;

  constructor(
    store: PreferenceStore | undefined,
    series: string,
    written: ReadingDirection | null,
    seenAsStrip: boolean | null,
    folderChoice?: ReadingModeChoice,
  ) {
    this.#store = store;
    this.#stored = new StoredPreference(store, `${KEY_PREFIX}${series}`);
    const detectedStrip = new StoredPreference(
      store,
      `${STRIP_KEY_PREFIX}${series}`,
    );
    const inherited = new StoredPreference(
      store,
      `${SERIES_FOLDER_MODE_KEY_PREFIX}${series}`,
    );
    const explicit = this.#stored.read();
    const explicitChoice =
      explicit === null
        ? undefined
        : (parseReadingModeChoice(explicit) ?? "automatic");
    const inheritedChoice = parseReadingModeChoice(inherited.read());
    const folderDefault =
      inheritedChoice ??
      (detectedStrip.read() === null ? folderChoice : undefined);
    if (
      explicitChoice === undefined &&
      inheritedChoice === undefined &&
      folderDefault !== undefined &&
      seenAsStrip !== null
    ) {
      inherited.writeIfPossible(folderDefault);
    }
    this.#choice =
      explicitChoice ??
      folderDefault ??
      parseReadingModeChoice(
        new StoredPreference(store, NEW_SERIES_KEY).read(),
      ) ??
      "automatic";
    this.#detected = detectDirection(
      new StoredPreference(store, `${DETECTED_KEY_PREFIX}${series}`),
      written,
    );
    this.#looksLikeStrip = detectStrip(detectedStrip, seenAsStrip);
  }

  /** What the reader shows, which is the preset's choice while one is being tried. */
  get choice(): ReadingModeChoice {
    return this.#triedChoice ?? this.#choice;
  }

  get direction(): ReadingDirection {
    return this.#directionOf(this.choice);
  }

  /** The direction the series reads in once a preset being tried is left. */
  get keptDirection(): ReadingDirection {
    return this.#directionOf(this.#choice);
  }

  #directionOf(choice: ReadingModeChoice): ReadingDirection {
    return choice === "leftToRight" || choice === "rightToLeft"
      ? choice
      : (this.#detected ?? DEFAULT_DIRECTION);
  }

  get mode(): ReadingMode {
    return this.#modeOf(this.choice);
  }

  /** The mode the series reads in once a preset being tried is left. */
  get keptMode(): ReadingMode {
    return this.#modeOf(this.#choice);
  }

  #modeOf(choice: ReadingModeChoice): ReadingMode {
    return choice === "longStrip" ||
      (choice === "automatic" && this.#looksLikeStrip)
      ? "longStrip"
      : "paged";
  }

  /** Whether the app reads the series as a long strip because its pages look like one. */
  get isStripDetected(): boolean {
    return this.choice === "automatic" && this.#looksLikeStrip;
  }

  /** Whether the direction left to the app comes from the series' books rather than the default. */
  get isDetected(): boolean {
    return this.choice === "automatic" && this.#detected !== undefined;
  }

  choose(choice: ReadingModeChoice): void {
    rememberPageTurnBeforeReaderHistory(this.#store, [this.#stored.read()]);
    this.#choice = choice;
    this.#stored.writeIfPossible(choice);
  }

  tryChoice(choice: ReadingModeChoice | undefined): void {
    this.#triedChoice = choice;
  }

  /** Reads this series as `choice`, and with `all` every series that has no choice of its own too. */
  chooseFor(scope: SettingsScope, choice: ReadingModeChoice): void {
    if (scope === "all") {
      new NewSeriesReadingMode(this.#store).choose(choice);
    }
    this.choose(choice);
  }
}

/** The reading mode a series starts in until one is chosen for it. */
export class NewSeriesReadingMode {
  choice: ReadingModeChoice = $state("automatic");

  readonly #store: PreferenceStore | undefined;
  readonly #stored: StoredPreference;

  constructor(store: PreferenceStore | undefined) {
    this.#store = store;
    this.#stored = new StoredPreference(store, NEW_SERIES_KEY);
    this.choice = parseReadingModeChoice(this.#stored.read()) ?? "automatic";
  }

  choose(choice: ReadingModeChoice): void {
    rememberPageTurnBeforeReaderHistory(this.#store, [this.#stored.read()]);
    this.choice = choice;
    this.#stored.writeIfPossible(choice);
  }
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
