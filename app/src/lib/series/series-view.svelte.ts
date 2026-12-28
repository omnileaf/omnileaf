import type { NavigationTarget } from "$app/navigation";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followsHistoryForBack } from "#lib/navigation/android-back.ts";

import { type FoundBook, foundBookOpened } from "./found-book.ts";

/** What the reader has opened and typed on a series page, which the page's height and so its scroll place depend on. */
export class SeriesView {
  isSummaryOpen = $state(false);
  isSummaryFolded = $state(false);
  areDetailsOpen = $state(false);
  isFindingBooks = $state(false);
  bookSearch = $state("");
  heldBooksHeight: number | undefined = $state();

  /** The page as it comes back from a book, without its search where Back closes that first, which one opened again would make take a step more. */
  onTheWayBack(
    platform: Platform,
    { url, params }: Pick<NavigationTarget, "url" | "params">,
  ): { readonly view: SeriesView; readonly foundBook: FoundBook | undefined } {
    if (!followsHistoryForBack(platform)) {
      return { view: this, foundBook: undefined };
    }
    const isSearching = this.isFindingBooks || this.bookSearch !== "";
    const view = new SeriesView();
    view.isSummaryOpen = this.isSummaryOpen;
    view.isSummaryFolded = this.isSummaryFolded;
    view.areDetailsOpen = this.areDetailsOpen;
    return {
      view,
      foundBook: isSearching
        ? foundBookOpened(params?.["book"], url.pathname)
        : undefined,
    };
  }
}
