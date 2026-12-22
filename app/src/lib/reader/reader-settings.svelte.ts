import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import {
  RIGHT_HAND_ZONES,
  type TapZoneMapping,
  tapZoneMappingIn,
} from "./tap-zone-mapping.ts";

export type PageLayout = "automatic" | "one" | "two";
export type PageFit = "screen" | "width" | "height";
export type PageFilter = (typeof PAGE_FILTERS)[number];
export type ReaderBackground = "black" | "grey" | "white";
export type ReaderControlsLook = "dark" | "matchApp";
export type SettingsScope = "series" | "all";
export type TapZones = (typeof TAP_ZONES)[number];
export type PageTurnStyle = (typeof PAGE_TURN_STYLES)[number];
export type TapToScroll = "topAndBottom" | "off";
export type AutoScrollChoice = "myPace" | "set";

export interface ReaderLight {
  readonly isOn: boolean;
  readonly brightness: number;
  readonly warmth: number;
}

export interface ReaderLook {
  readonly layout: PageLayout;
  readonly fit: PageFit;
  readonly pageFilter: PageFilter;
  readonly background: ReaderBackground;
  readonly controls: ReaderControlsLook;
  readonly light: ReaderLight;
  readonly keepsScreenOn: boolean;
  readonly cropsBorders: boolean;
  readonly showsPageCount: boolean;
  readonly turnsPagesWithVolumeKeys: boolean;
  readonly tapZones: TapZones;
  readonly customTapZones: TapZoneMapping;
  readonly pageTurn: PageTurnStyle;
  readonly tapToScroll: TapToScroll;
  readonly autoScrollSpeed: AutoScrollChoice;
  readonly screensPerMinute: number;
  readonly pausesAtEnd: boolean;
}

type ScopedLookKey = Exclude<keyof ReaderLook, "screensPerMinute">;

export const PAGE_LAYOUTS: readonly PageLayout[] = ["automatic", "one", "two"];
export const PAGE_FILTERS = [
  "original",
  "paper",
  "sepia",
  "greyscale",
  "highContrast",
] as const;
export const PAGE_FITS: readonly PageFit[] = ["screen", "width", "height"];
export const READER_BACKGROUNDS: readonly ReaderBackground[] = [
  "black",
  "grey",
  "white",
];
export const TAP_ZONES = [
  "edges",
  "lShape",
  "leftHand",
  "rightHand",
  "custom",
  "off",
] as const;
export const PAGE_TURN_SPEEDS = ["instant", "fast", "normal", "slow"] as const;
const PAGE_TURN_STYLES = [...PAGE_TURN_SPEEDS, "slide"] as const;
export const TAP_TO_SCROLL: readonly TapToScroll[] = ["topAndBottom", "off"];
export const AUTO_SCROLL_CHOICES: readonly AutoScrollChoice[] = [
  "myPace",
  "set",
];
export const CONTROLS_LOOKS: readonly ReaderControlsLook[] = [
  "dark",
  "matchApp",
];

export const DEFAULT_LOOK: ReaderLook = {
  layout: "automatic",
  fit: "screen",
  pageFilter: "original",
  background: "black",
  controls: "dark",
  light: { isOn: false, brightness: 80, warmth: 20 },
  keepsScreenOn: true,
  cropsBorders: false,
  showsPageCount: true,
  turnsPagesWithVolumeKeys: false,
  tapZones: "edges",
  customTapZones: RIGHT_HAND_ZONES,
  pageTurn: "normal",
  tapToScroll: "topAndBottom",
  autoScrollSpeed: "myPace",
  screensPerMinute: 3,
  pausesAtEnd: true,
};

const ALL_KEY = "omnileaf.readerSettings.all";
const SERIES_KEY_PREFIX = "omnileaf.readerSettings.series.";
const SCOPE_KEY_PREFIX = "omnileaf.readerSettings.scope.";
const SPEED_SAVED_FOR_KEY_PREFIX = "omnileaf.readerSettings.speedSavedFor.";
const PERCENT = { lowest: 0, highest: 100 };
export const SCREENS_PER_MINUTE = { slowest: 1, fastest: 12, step: 1 } as const;

function oneOf<T>(choices: readonly T[], value: unknown): T | undefined {
  return choices.find((choice) => choice === value);
}

function percent(value: unknown): number | undefined {
  return typeof value === "number" &&
    value >= PERCENT.lowest &&
    value <= PERCENT.highest
    ? value
    : undefined;
}

function lightIn(value: unknown): ReaderLight | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { isOn, brightness, warmth } = value as Record<string, unknown>;
  const read = { brightness: percent(brightness), warmth: percent(warmth) };
  return typeof isOn === "boolean" &&
    read.brightness !== undefined &&
    read.warmth !== undefined
    ? { isOn, brightness: read.brightness, warmth: read.warmth }
    : undefined;
}

function screensPerMinute(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isInteger(
      (value - SCREENS_PER_MINUTE.slowest) / SCREENS_PER_MINUTE.step,
    ) &&
    value >= SCREENS_PER_MINUTE.slowest &&
    value <= SCREENS_PER_MINUTE.fastest
    ? value
    : undefined;
}

function flag(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/** Keeps only what it understands, so a stored look from another version reads as no change. */
function lookIn(text: string | null): Partial<ReaderLook> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text ?? "{}");
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) {
    return {};
  }
  const stored = parsed as Record<string, unknown>;
  const read: Partial<Record<keyof ReaderLook, unknown>> = {
    layout: oneOf(PAGE_LAYOUTS, stored.layout),
    fit: oneOf(PAGE_FITS, stored.fit),
    pageFilter: oneOf(PAGE_FILTERS, stored.pageFilter),
    background: oneOf(READER_BACKGROUNDS, stored.background),
    controls: oneOf(CONTROLS_LOOKS, stored.controls),
    light: lightIn(stored.light),
    keepsScreenOn: flag(stored.keepsScreenOn),
    cropsBorders: flag(stored.cropsBorders),
    showsPageCount: flag(stored.showsPageCount),
    turnsPagesWithVolumeKeys: flag(stored.turnsPagesWithVolumeKeys),
    tapZones: oneOf(TAP_ZONES, stored.tapZones),
    customTapZones: tapZoneMappingIn(stored.customTapZones),
    pageTurn: oneOf(PAGE_TURN_STYLES, stored.pageTurn),
    tapToScroll: oneOf(TAP_TO_SCROLL, stored.tapToScroll),
    autoScrollSpeed: oneOf(AUTO_SCROLL_CHOICES, stored.autoScrollSpeed),
    screensPerMinute: screensPerMinute(stored.screensPerMinute),
    pausesAtEnd: flag(stored.pausesAtEnd),
  };
  return Object.fromEntries(
    Object.entries(read).filter(([, value]) => value !== undefined),
  );
}

type ReaderPreferenceStore = PreferenceStore &
  Partial<Pick<Storage, "key" | "length">>;

const READER_HISTORY_PREFIXES = [
  "omnileaf.readerSettings.",
  "omnileaf.readerGuide.",
  "omnileaf.readerHints.",
  "omnileaf.readingDirection.",
];

function hasReaderHistory(
  store: ReaderPreferenceStore | undefined,
  knownEntries: readonly (string | null)[],
): boolean {
  if (knownEntries.some((entry) => entry !== null)) {
    return true;
  }
  try {
    for (let index = 0; index < (store?.length ?? 0); index += 1) {
      const key = store?.key?.(index);
      if (
        key === "omnileaf.readingMode.newSeries" ||
        READER_HISTORY_PREFIXES.some((prefix) => key?.startsWith(prefix))
      ) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function sharedLookIn(
  stored: StoredPreference,
  store: ReaderPreferenceStore | undefined,
  knownEntries: readonly (string | null)[] = [],
): ReaderLook {
  const text = stored.read();
  const look = lookIn(text);
  const pageTurn =
    look.pageTurn ??
    (text !== null || hasReaderHistory(store, knownEntries)
      ? "instant"
      : DEFAULT_LOOK.pageTurn);
  return { ...DEFAULT_LOOK, ...look, pageTurn };
}

function keepNewReaderPageTurn(stored: StoredPreference): void {
  stored.writeIfPossible(JSON.stringify({ pageTurn: DEFAULT_LOOK.pageTurn }));
}

export function rememberPageTurnBeforeReaderHistory(
  store: ReaderPreferenceStore | undefined,
  knownEntries: readonly (string | null)[],
): void {
  const stored = new StoredPreference(store, ALL_KEY);
  if (stored.read() === null && !hasReaderHistory(store, knownEntries)) {
    keepNewReaderPageTurn(stored);
  }
}

function scopeIn(stored: string | null): SettingsScope | undefined {
  return stored === "series" || stored === "all" ? stored : undefined;
}

/** How the reader shows one series' books, set for that series or shared by every series. */
export class ReaderSettings {
  scope: SettingsScope = $state("all");
  speedSavedFor: SettingsScope = $state("series");

  #shared: ReaderLook = $state(DEFAULT_LOOK);
  #own: Partial<ReaderLook> = $state({});
  #pageFilterPreview: PageFilter | undefined = $state();
  readonly #sharedStored: StoredPreference;
  readonly #ownStored: StoredPreference;
  readonly #scopeStored: StoredPreference;
  readonly #speedSavedForStored: StoredPreference;
  #isScopeChosen = false;

  constructor(
    store: ReaderPreferenceStore | undefined,
    series: string,
    startingScope: SettingsScope = "all",
  ) {
    this.#sharedStored = new StoredPreference(store, ALL_KEY);
    this.#ownStored = new StoredPreference(
      store,
      `${SERIES_KEY_PREFIX}${series}`,
    );
    this.#scopeStored = new StoredPreference(
      store,
      `${SCOPE_KEY_PREFIX}${series}`,
    );
    this.#speedSavedForStored = new StoredPreference(
      store,
      `${SPEED_SAVED_FOR_KEY_PREFIX}${series}`,
    );
    const own = this.#ownStored.read();
    const scope = this.#scopeStored.read();
    const speedSavedFor = this.#speedSavedForStored.read();
    this.#shared = sharedLookIn(this.#sharedStored, store, [
      own,
      scope,
      speedSavedFor,
    ]);
    this.#own = lookIn(own);
    const chosenScope = scopeIn(scope);
    this.#isScopeChosen = chosenScope !== undefined;
    this.scope = chosenScope ?? startingScope;
    this.speedSavedFor = speedSavedFor === "all" ? "all" : "series";
  }

  get look(): ReaderLook {
    const look =
      this.scope === "series"
        ? { ...this.#shared, ...this.#own }
        : this.#shared;
    return { ...look, screensPerMinute: this.speed };
  }

  get visiblePageFilter(): PageFilter {
    return this.#pageFilterPreview ?? this.look.pageFilter;
  }

  get hasPageFilterPreview(): boolean {
    return this.#pageFilterPreview !== undefined;
  }

  previewPageFilter(filter: PageFilter): void {
    this.#pageFilterPreview =
      filter === this.look.pageFilter ? undefined : filter;
  }

  applyPageFilter(): void {
    const filter = this.#pageFilterPreview;
    if (filter !== undefined) {
      this.cancelPageFilter();
      this.change("pageFilter", filter);
    }
  }

  cancelPageFilter(): void {
    this.#pageFilterPreview = undefined;
  }

  change<Key extends ScopedLookKey>(key: Key, value: ReaderLook[Key]): void {
    if (!this.#isScopeChosen) {
      this.applyTo(this.scope);
    }
    if (this.scope === "series") {
      this.#keepOwn({ ...this.#own, [key]: value });
    } else {
      this.#keepShared({ ...this.#shared, [key]: value });
    }
  }

  applyTo(scope: SettingsScope): void {
    if (this.scope !== scope) {
      this.cancelPageFilter();
    }
    this.rememberDefaultPageTurn();
    this.scope = scope;
    this.#isScopeChosen = true;
    this.#scopeStored.writeIfPossible(scope);
  }

  get speed(): number {
    return this.#own.screensPerMinute ?? this.#shared.screensPerMinute;
  }

  get defaultSpeed(): number {
    return this.#shared.screensPerMinute;
  }

  saveSpeedFor(scope: SettingsScope): void {
    this.rememberDefaultPageTurn();
    this.speedSavedFor = scope;
    this.#speedSavedForStored.writeIfPossible(scope);
    this.changeSpeed(this.speed);
  }

  changeSpeed(screensPerMinute: number): void {
    if (this.speedSavedFor === "series") {
      this.#keepOwn({ ...this.#own, screensPerMinute });
    } else {
      this.#keepShared({ ...this.#shared, screensPerMinute });
      this.useDefaultSpeed();
    }
  }

  useDefaultSpeed(): void {
    if (this.#own.screensPerMinute === undefined) {
      return;
    }
    const own = { ...this.#own };
    delete own.screensPerMinute;
    this.#keepOwn(own);
  }

  rememberDefaultPageTurn(): void {
    if (
      this.#shared.pageTurn === "normal" &&
      this.#sharedStored.read() === null
    ) {
      keepNewReaderPageTurn(this.#sharedStored);
    }
  }

  #keepOwn(own: Partial<ReaderLook>): void {
    this.rememberDefaultPageTurn();
    this.#own = own;
    this.#ownStored.writeIfPossible(JSON.stringify(own));
  }

  #keepShared(shared: ReaderLook): void {
    this.#shared = shared;
    this.#sharedStored.writeIfPossible(JSON.stringify(shared));
  }
}

/** The look every series starts with until it's given its own, as Settings › Reader sets it. */
export class ReaderDefaults {
  #look: ReaderLook = $state(DEFAULT_LOOK);
  readonly #stored: StoredPreference;

  constructor(store: ReaderPreferenceStore | undefined) {
    this.#stored = new StoredPreference(store, ALL_KEY);
    this.#look = sharedLookIn(this.#stored, store);
  }

  get look(): ReaderLook {
    return this.#look;
  }

  change<Key extends keyof ReaderLook>(key: Key, value: ReaderLook[Key]): void {
    this.#look = { ...this.#look, [key]: value };
    this.#stored.writeIfPossible(JSON.stringify(this.#look));
  }
}

export function readerDefaults(): ReaderDefaults {
  return new ReaderDefaults(browserPreferenceStore());
}

export function readerSettings(series: string): ReaderSettings {
  const startingScope =
    series !== "" && new AndroidPhone().isOn ? "series" : "all";
  return new ReaderSettings(browserPreferenceStore(), series, startingScope);
}
