import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import {
  browserStorage,
  type PreferenceStore,
  readPreference,
  rememberPreference,
} from "#lib/preferences/preference-store.ts";

import {
  chooseOption,
  DEFAULT_SCREENSHOT_MODE,
  type OptionChoice,
  parseScreenshotModeSettings,
  type ScreenshotModeActivity,
  type ScreenshotModeOptions,
  type ScreenshotModeSettings,
  settle,
  turnOff,
  turnOn,
} from "./screenshot-mode";

const PREFERENCE_KEY = "omnileaf.screenshotMode";
/** Marks a report capture holding the engine on, so a start that finds it left by a reload or a killed app turns the engine back off. */
const REPORT_HOLD_KEY = "omnileaf.screenshotModeReportHold";
const HELD = "held";
const ENDED = "ended";

export interface Clock {
  now(): number;
  at(time: number, run: () => void): () => void;
}

export interface ScreenshotModeEngine {
  setOn(isOn: boolean): Promise<void>;
  reportFailure(error: unknown): void;
}

export class ScreenshotMode {
  #settings: ScreenshotModeSettings = $state.raw(DEFAULT_SCREENSHOT_MODE);
  #reportHolds = $state(0);
  #cancelTurningOff: (() => void) | undefined;
  readonly #maskListeners = new SvelteSet<() => void>();
  #engineIsMasked = false;
  #engineReady: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: PreferenceStore | undefined,
    private readonly clock: Clock,
    private readonly engine: ScreenshotModeEngine,
  ) {
    const stored = parseScreenshotModeSettings(
      readPreference(store, PREFERENCE_KEY),
    );
    this.#apply(settle(stored, clock.now()));
    const wasHeldForReport = readPreference(store, REPORT_HOLD_KEY) === HELD;
    if (wasHeldForReport) {
      rememberPreference(store, REPORT_HOLD_KEY, ENDED);
    }
    const mayHaveLeftEngineOn =
      wasHeldForReport || stored.activity.kind !== "off";
    if (mayHaveLeftEngineOn && !this.isOn) {
      this.#engineReady = this.#tellEngine(false);
    }
  }

  get engineReady(): Promise<void> {
    return this.#engineReady;
  }

  get activity(): ScreenshotModeActivity {
    return this.#settings.activity;
  }

  get options(): ScreenshotModeOptions {
    const options = this.#settings.options;
    return this.#reportHolds === 0
      ? options
      : { ...options, blankReaderPages: true };
  }

  get isOn(): boolean {
    return this.activity.kind !== "off" || this.#reportHolds > 0;
  }

  get showsLabel(): boolean {
    return this.isOn && this.#settings.options.showLabel;
  }

  toggle(): void {
    this.#apply(
      this.activity.kind !== "off"
        ? turnOff(this.#settings)
        : turnOn(this.#settings, this.clock.now()),
    );
  }

  holdForReport(): () => void {
    const wasOn = this.isOn;
    this.#reportHolds++;
    rememberPreference(this.store, REPORT_HOLD_KEY, HELD);
    this.#syncEngine(wasOn);
    let held = true;
    return () => {
      if (!held) {
        return;
      }
      held = false;
      const wasOn = this.isOn;
      this.#reportHolds--;
      if (this.#reportHolds === 0) {
        rememberPreference(this.store, REPORT_HOLD_KEY, ENDED);
      }
      this.#syncEngine(wasOn);
    };
  }

  onMaskChanged(listener: () => void): () => void {
    this.#maskListeners.add(listener);
    return () => {
      this.#maskListeners.delete(listener);
    };
  }

  async reportMaskIsReady(): Promise<boolean> {
    await this.#engineReady;
    return this.#reportHolds > 0 && this.#engineIsMasked;
  }

  choose(choice: OptionChoice): void {
    this.#apply(chooseOption(this.#settings, choice, this.clock.now()));
  }

  /** Timers pause while the device sleeps, so this catches up with the wall clock when the app comes back. */
  settle(): void {
    this.#apply(settle(this.#settings, this.clock.now()));
  }

  #apply(settings: ScreenshotModeSettings): void {
    const wasOn = this.isOn;
    this.#settings = settings;
    this.#syncEngine(wasOn);
    rememberPreference(this.store, PREFERENCE_KEY, JSON.stringify(settings));
    this.#scheduleTurningOff(settings.activity);
  }

  #syncEngine(wasOn: boolean): void {
    const isOn = this.isOn;
    if (isOn !== wasOn) {
      for (const listener of this.#maskListeners) {
        listener();
      }
      this.#engineReady = this.#engineReady.then(() => this.#tellEngine(isOn));
    }
  }

  async #tellEngine(isOn: boolean): Promise<void> {
    try {
      await this.engine.setOn(isOn);
      this.#engineIsMasked = isOn;
    } catch (error) {
      this.#engineIsMasked = false;
      this.engine.reportFailure(error);
      if (isOn && this.activity.kind !== "off") {
        this.#apply(turnOff(this.#settings));
      }
    }
  }

  #scheduleTurningOff(activity: ScreenshotModeActivity): void {
    this.#cancelTurningOff?.();
    this.#cancelTurningOff =
      activity.kind === "onUntil"
        ? this.clock.at(activity.turnsOffAt, () => {
            this.settle();
          })
        : undefined;
  }
}

const browserClock: Clock = {
  now: () => Date.now(),
  at: (time, run) => {
    const timer = setTimeout(run, Math.max(0, time - Date.now()));
    return () => {
      clearTimeout(timer);
    };
  },
};

export function screenshotModeForDocument(
  engine: ScreenshotModeEngine,
): ScreenshotMode {
  return new ScreenshotMode(browserStorage(), browserClock, engine);
}

export const [getScreenshotMode, setScreenshotMode, hasScreenshotMode] =
  createContext<ScreenshotMode>();
