import { assertNever } from "#lib/assert-never.ts";
import type { SystemContrast } from "#lib/ipc/bindings.ts";
import { ChoiceOverSystem } from "#lib/preferences/choice-over-system.svelte.ts";
import {
  browserPreferenceStore,
  type ForgettingPreferenceStore,
} from "#lib/preferences/stored-preference.ts";

import { type Contrast, followContrast } from "./display-modes";
import { currentPlatform } from "./platform";

const PREFERENCE_KEY = "omnileaf.higherContrast";

function highestContrast(): Contrast {
  return currentPlatform() === "ios" ? "more" : "high";
}

function drawnFor(contrast: SystemContrast): Contrast | undefined {
  switch (contrast) {
    case "standard":
      return undefined;
    case "medium":
      return "medium";
    case "high":
      return highestContrast();
    default:
      return assertNever(contrast);
  }
}

export class ContrastChoice {
  #system: SystemContrast = $state("standard");
  #marked: Contrast | undefined;

  readonly #choice: ChoiceOverSystem;

  constructor(store: ForgettingPreferenceStore | undefined) {
    this.#choice = new ChoiceOverSystem(store, PREFERENCE_KEY);
  }

  get isHigher(): boolean {
    return this.#choice.isOn;
  }

  get drawn(): Contrast | undefined {
    const { chosen } = this.#choice;
    if (chosen === undefined) {
      return drawnFor(this.#system);
    }
    return chosen ? highestContrast() : undefined;
  }

  followSystem(contrast: SystemContrast): void {
    this.#system = contrast;
    this.#choice.followSystem(contrast !== "standard");
    this.#mark();
  }

  choose(isHigher: boolean): void {
    this.#choice.choose(isHigher);
    this.#mark();
  }

  #mark(): void {
    const { drawn } = this;
    if (drawn !== this.#marked) {
      this.#marked = drawn;
      followContrast(drawn);
    }
  }
}

export const contrastChoice = new ContrastChoice(browserPreferenceStore());
