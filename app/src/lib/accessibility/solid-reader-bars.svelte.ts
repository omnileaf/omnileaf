import type { Contrast } from "#lib/page/display-modes.ts";
import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
} from "#lib/preferences/stored-preference.ts";
import { StoredSwitch } from "#lib/preferences/stored-switch.ts";

const SOLID_BARS_KEY = "omnileaf.solidReaderBars";

const KEEPS_BARS_SOLID = {
  more: false,
  medium: true,
  high: true,
} satisfies Record<Contrast, boolean>;

interface DrawnContrast {
  readonly drawn: Contrast | undefined;
}

export class SolidReaderBars {
  isChosen = $state(false);

  readonly #stored: StoredSwitch;
  readonly #contrast: DrawnContrast;

  constructor(store: PreferenceStore | undefined, contrast: DrawnContrast) {
    this.#stored = new StoredSwitch(store, SOLID_BARS_KEY);
    this.#contrast = contrast;
    this.isChosen = this.#stored.read() ?? false;
  }

  get isKeptByContrast(): boolean {
    const { drawn } = this.#contrast;
    return drawn !== undefined && KEEPS_BARS_SOLID[drawn];
  }

  get isOn(): boolean {
    return this.isChosen || this.isKeptByContrast;
  }

  choose(isSolid: boolean): void {
    this.isChosen = isSolid;
    this.#stored.writeIfPossible(isSolid);
  }
}

export const solidReaderBars = new SolidReaderBars(
  browserPreferenceStore(),
  contrastChoice,
);
