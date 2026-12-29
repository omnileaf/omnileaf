import { m } from "#lib/paraglide/messages.js";

import { ALL_SERIES, OPENS_ON_LAST_TAB } from "./library-tab.svelte.ts";
import { type ArrangedTab, tabKey, tabNameShown } from "./library-tabs.ts";

export interface OpensOnChoice {
  readonly value: string;
  readonly label: string;
}

/** What the library can open on: the tab used last, then each tab that shows. */
export function opensOnChoices(
  tabs: readonly ArrangedTab[],
  usesStandIns: boolean,
): readonly OpensOnChoice[] {
  return [
    { value: OPENS_ON_LAST_TAB, label: m.library_opens_on_last() },
    ...tabs
      .filter(({ isHidden }) => !isHidden)
      .map((tab) => ({
        value: tabKey(tab.id),
        label: tabNameShown(tab, usesStandIns),
      })),
  ];
}

/** The choice shown as chosen, which is All once the tab chosen is hidden or gone. */
export function shownOpensOn(
  chosen: string,
  choices: readonly OpensOnChoice[],
): string {
  return choices.some(({ value }) => value === chosen) ? chosen : ALL_SERIES;
}
