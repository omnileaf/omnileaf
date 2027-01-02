import { contrastChoice } from "#lib/page/contrast-choice.svelte.ts";
import {
  type Contrast,
  followSolidReaderBars,
} from "#lib/page/display-modes.ts";
import { ChoiceOverSystem } from "#lib/preferences/choice-over-system.svelte.ts";
import {
  browserPreferenceStore,
  type ForgettingPreferenceStore,
} from "#lib/preferences/stored-preference.ts";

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
  readonly #choice: ChoiceOverSystem;
  readonly #contrast: DrawnContrast;

  constructor(
    store: ForgettingPreferenceStore | undefined,
    contrast: DrawnContrast,
  ) {
    this.#choice = new ChoiceOverSystem(store, SOLID_BARS_KEY);
    this.#contrast = contrast;
  }

  get isChosen(): boolean {
    return this.#choice.isOn;
  }

  get isKeptByContrast(): boolean {
    const { drawn } = this.#contrast;
    return drawn !== undefined && KEEPS_BARS_SOLID[drawn];
  }

  get isOn(): boolean {
    return this.isChosen || this.isKeptByContrast;
  }

  markDocument(): void {
    followSolidReaderBars(this.isChosen);
  }

  followSystem(isTransparencyReduced: boolean): void {
    this.#choice.followSystem(isTransparencyReduced);
    this.markDocument();
  }

  choose(isSolid: boolean): void {
    this.#choice.choose(isSolid);
    this.markDocument();
  }
}

export const solidReaderBars = new SolidReaderBars(
  browserPreferenceStore(),
  contrastChoice,
);
