import { createContext } from "svelte";

import type { GridRows } from "#lib/virtual-grid/grid-keys.ts";

/** A book opened from a search, and where its row stood on the screen. */
export interface FoundBook {
  readonly book: string;
  readonly top: number;
}

/** The row in a list of books that opens the book at `path`. */
export function foundBookOpened(
  book: string | undefined,
  path: string,
): FoundBook | undefined {
  const row = [
    ...document.querySelectorAll(
      `[data-place-rows] :is(li, tr) a[href="${CSS.escape(path)}"]`,
    ),
  ]
    .find((link) => link.getBoundingClientRect().height > 0)
    ?.closest("li, tr");
  return book === undefined || row === null || row === undefined
    ? undefined
    : { book, top: row.getBoundingClientRect().top };
}

/** Brings the book a closed search had found back to where it was, once, in the list it is one of many in. */
export class FoundBookReturn {
  #found: FoundBook | undefined;

  constructor(found: FoundBook | undefined) {
    this.#found = found;
  }

  rowsReady(rows: GridRows): void {
    const found = this.#found;
    this.#found = undefined;
    if (found !== undefined && rows.has(found.book)) {
      void rows.keep({ key: found.book, topFor: () => found.top });
    }
  }
}

const [getFoundBookReturn, setFoundBookReturn, hasFoundBookReturn] =
  createContext<FoundBookReturn>();

export { setFoundBookReturn };

export function foundBookReturn(): FoundBookReturn | undefined {
  return hasFoundBookReturn() ? getFoundBookReturn() : undefined;
}
