/** A search an iPhone's page holds open at the bottom of the screen, where its own tab is the way back out. */
export interface OpenSearch {
  readonly backLabel: () => string;
  readonly close: () => void;
}

export class BottomSearch {
  #open = $state.raw<OpenSearch>();

  get open(): OpenSearch | undefined {
    return this.#open;
  }

  /** Holds a search open until what this returns is called. */
  hold(search: OpenSearch): () => void {
    this.#open = search;
    return () => {
      if (this.#open === search) {
        this.#open = undefined;
      }
    };
  }
}

export const bottomSearch = new BottomSearch();
