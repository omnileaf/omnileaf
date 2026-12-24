import { createContext } from "svelte";

import type { NavigationType } from "$app/navigation";
import type { AdultTreatment } from "#lib/ipc/bindings.ts";

import type { KeptBooks } from "./listed-series-books.svelte";
import type { SeriesShown } from "./series-overview";

export interface SeriesScreen {
  readonly shown: SeriesShown;
  readonly books: KeptBooks | undefined;
  readonly adultTreatment: AdultTreatment | undefined;
  readonly keepsDetailEdits: boolean;
  readonly keepsLabels: boolean;
}

/** Keeps what the series page last left for a book was showing, so coming back draws it at once while it is read again. */
export class SeriesReturn {
  #left: { readonly id: string; readonly screen: SeriesScreen } | undefined;

  keep(id: string, screen: SeriesScreen): void {
    this.#left = { id, screen };
  }

  take(
    type: NavigationType | null | undefined,
    id: string,
  ): SeriesScreen | undefined {
    const left = this.#left;
    this.#left = undefined;
    return type === "popstate" && left?.id === id ? left.screen : undefined;
  }
}

export const [getSeriesReturn, setSeriesReturn] = createContext<SeriesReturn>();
