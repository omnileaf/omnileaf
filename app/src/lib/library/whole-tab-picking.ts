import type { IpcError } from "#lib/ipc/bindings.ts";
import type { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

export type SeriesIdsRead =
  | { readonly status: "ok"; readonly data: readonly SeriesId[] }
  | { readonly status: "error"; readonly error: IpcError };

export interface WholeTabReads {
  readonly read: () => Promise<SeriesIdsRead>;
  readonly onFailure: (error: IpcError) => void;
}

/** Picks from every series a tab lists, the ones it has yet to load among them. */
export class WholeTabPicking {
  #lastAsked = 0;

  constructor(
    private readonly selection: Selection<SeriesId>,
    private readonly reads: WholeTabReads,
  ) {}

  selectAll(): Promise<void> {
    return this.#pickFromTab((listed) => {
      this.selection.pickAll(listed);
    });
  }

  invert(): Promise<void> {
    return this.#pickFromTab((listed) => {
      this.selection.invert(listed);
    });
  }

  /** Drops an answer the reader has moved on from, and leaves alone each series tapped while it was on its way. */
  async #pickFromTab(
    pick: (listed: readonly SeriesId[]) => void,
  ): Promise<void> {
    const { selection, reads } = this;
    const { round } = selection;
    const pickedBefore = new Set(selection.picked);
    this.#lastAsked += 1;
    const asked = this.#lastAsked;
    const answer = await reads.read();
    if (asked !== this.#lastAsked || round !== selection.round) {
      return;
    }
    if (answer.status === "error") {
      reads.onFailure(answer.error);
      return;
    }
    pick(
      answer.data.filter((id) => pickedBefore.has(id) === selection.has(id)),
    );
  }
}
