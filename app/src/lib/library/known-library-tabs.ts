import {
  browserPreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

const KEY = "omnileaf.libraryHasTabs";
const HAS_TABS = "yes";
const HAS_NO_TABS = "no";

export class KnownLibraryTabs {
  readonly #stored = new StoredPreference(browserPreferenceStore(), KEY);

  get areExpected(): boolean {
    return this.#stored.read() === HAS_TABS;
  }

  note(hasTabs: boolean): void {
    this.#stored.writeIfPossible(hasTabs ? HAS_TABS : HAS_NO_TABS);
  }
}

export type TabsReading = "pending" | "read" | "failed";
