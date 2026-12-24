import { labelKey } from "#lib/library/label-key.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import {
  type PresetLook,
  presetLookIn,
  presetLookOf,
  type ReaderSettings,
} from "./reader-settings.svelte.ts";
import {
  READING_MODE_CHOICES,
  type ReadingModeChoice,
  type SeriesReadingDirection,
} from "./reading-direction.svelte.ts";

/** The reading settings saved under one name, where a setting left out is one the preset leaves as it is. */
export interface ReadingPreset {
  readonly mode?: ReadingModeChoice;
  readonly look: PresetLook;
}

interface SavedReadingPreset {
  readonly name: string;
  readonly preset: ReadingPreset;
}

interface StoredReadingPreset {
  readonly name: string;
  readonly stored: Readonly<Record<string, unknown>>;
  readonly preset: ReadingPreset | undefined;
}

/** The reader's side of a preset, which is tried on, left or applied as one. */
export interface PresetTarget {
  readonly settings: ReaderSettings;
  readonly reading: SeriesReadingDirection;
}

export const BUILT_IN_PRESET_IDS = ["comics", "manga", "wideScans"] as const;
export type BuiltInPresetId = (typeof BUILT_IN_PRESET_IDS)[number];

export const BUILT_IN_PRESETS: Readonly<
  Record<BuiltInPresetId, ReadingPreset>
> = {
  comics: {
    mode: "leftToRight",
    look: {
      layout: "automatic",
      fit: "screen",
      background: "black",
      pageFilter: "original",
    },
  },
  manga: {
    mode: "rightToLeft",
    look: {
      layout: "automatic",
      fit: "screen",
      background: "black",
      pageFilter: "original",
    },
  },
  wideScans: {
    mode: "leftToRight",
    look: {
      layout: "two",
      fit: "screen",
      background: "grey",
      pageFilter: "original",
    },
  },
};

export const PRESET_NAME_LIMIT = 30;
const PRESETS_KEY = "omnileaf.readingPresets";
const PICKED_KEY = "omnileaf.readingPresetPicked";
const INVISIBLE_CHARACTERS = /\p{Default_Ignorable_Code_Point}/gu;

function nameKey(name: string): string {
  return labelKey(name.replace(INVISIBLE_CHARACTERS, ""));
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function presetIn({
  mode: storedMode,
  ...storedLook
}: Readonly<Record<string, unknown>>): ReadingPreset | undefined {
  const look = presetLookIn(storedLook);
  if (look === undefined) {
    return undefined;
  }
  if (storedMode === undefined) {
    return Object.keys(look).length === 0 ? undefined : { look };
  }
  const mode = READING_MODE_CHOICES.find((choice) => choice === storedMode);
  return mode === undefined ? undefined : { mode, look };
}

function presetsIn(text: string | null): StoredReadingPreset[] {
  let entries: unknown;
  try {
    entries = JSON.parse(text ?? "[]");
  } catch {
    return [];
  }
  const found: StoredReadingPreset[] = [];
  for (const entry of Array.isArray(entries) ? (entries as unknown[]) : []) {
    if (
      !isRecord(entry) ||
      typeof entry.name !== "string" ||
      !isRecord(entry.preset) ||
      nameKey(entry.name) === "" ||
      found.some(({ name }) => name === entry.name)
    ) {
      continue;
    }
    const { name, preset } = entry;
    found.push({ name, stored: preset, preset: presetIn(preset) });
  }
  return found;
}

/** The presets a reader saved, kept with the other reader settings and shared by every series. */
export class ReadingPresets {
  #presets: readonly StoredReadingPreset[] = $state.raw([]);
  #picked: string | null = $state(null);
  readonly #stored: StoredPreference;
  readonly #pickedStored: StoredPreference;

  constructor(store: PreferenceStore | undefined) {
    this.#stored = new StoredPreference(store, PRESETS_KEY);
    this.#pickedStored = new StoredPreference(store, PICKED_KEY);
    this.#presets = presetsIn(this.#stored.read());
    this.#picked = this.#pickedStored.read();
  }

  /** Only presets this version understands in full, while the others stay stored for the version that saved them. */
  get saved(): readonly SavedReadingPreset[] {
    return this.#presets.flatMap(({ name, preset }) =>
      preset === undefined ? [] : [{ name, preset }],
    );
  }

  /** Which preset was picked last, to tell apart presets that hold the same settings. */
  get picked(): string | null {
    return this.#picked;
  }

  pick(preset: string): void {
    this.#picked = preset;
    this.#pickedStored.writeIfPossible(preset);
  }

  nameProblem(
    name: string,
    reserved: readonly string[],
  ): "blank" | "taken" | undefined {
    const key = nameKey(name);
    if (key === "") {
      return "blank";
    }
    const taken = [...reserved, ...this.#latest().map((saved) => saved.name)];
    return taken.some((other) => nameKey(other) === key) ? "taken" : undefined;
  }

  save(name: string, { mode, look }: ReadingPreset): void {
    const stored = { ...(mode === undefined ? {} : { mode }), ...look };
    this.#keep([
      ...this.#latest(),
      { name: name.trim(), stored, preset: presetIn(stored) },
    ]);
  }

  delete(name: string): void {
    this.#keep(this.#latest().filter((saved) => saved.name !== name));
  }

  #latest(): readonly StoredReadingPreset[] {
    const text = this.#stored.read();
    return text === null ? this.#presets : presetsIn(text);
  }

  #keep(presets: readonly StoredReadingPreset[]): void {
    this.#presets = presets;
    this.#stored.writeIfPossible(
      JSON.stringify(
        presets.map(({ name, stored }) => ({ name, preset: stored })),
      ),
    );
  }
}

export function readingPresets(): ReadingPresets {
  return new ReadingPresets(browserPreferenceStore());
}

/** What saving a preset now would keep, which is what the reader sees. */
export function shownPreset({
  settings,
  reading,
}: PresetTarget): ReadingPreset {
  return {
    mode: reading.presetChoice,
    look: {
      ...presetLookOf(settings.look),
      pageFilter: settings.visiblePageFilter,
    },
  };
}

/** Whether applying `preset` would leave `shown` as it is. */
export function isPresetShown(
  preset: ReadingPreset,
  shown: ReadingPreset,
): boolean {
  const look: Readonly<Record<string, unknown>> = { ...shown.look };
  return (
    (preset.mode === undefined || preset.mode === shown.mode) &&
    Object.entries(preset.look).every(([key, value]) => look[key] === value)
  );
}

/** Shows `preset` in the reader without keeping any of it. */
export function tryPreset(
  { settings, reading }: PresetTarget,
  { mode, look }: ReadingPreset,
): void {
  settings.tryPreset(look);
  reading.tryChoice(mode);
}

/** Puts the reader back as it was before a preset was tried. */
export function leavePreset({ settings, reading }: PresetTarget): void {
  settings.leavePreset();
  reading.tryChoice(undefined);
}

/** Keeps the look of `preset` for the series the reader's settings apply to, and its reading mode for the series being read, which with all series is also the mode for new series unless it leaves the mode to the app. */
export function applyPreset(
  target: PresetTarget,
  { mode, look }: ReadingPreset,
): void {
  const { settings, reading } = target;
  leavePreset(target);
  settings.applyPreset(look);
  if (mode !== undefined) {
    if (settings.scope === "all" && mode !== "automatic") {
      reading.newSeries.choose(mode);
    }
    reading.choose(mode);
  }
}
