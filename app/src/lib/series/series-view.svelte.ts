/** What the reader has opened and typed on a series page, which the page's height and so its scroll place depend on. */
export class SeriesView {
  isSummaryOpen = $state(false);
  isSummaryFolded = $state(false);
  areDetailsOpen = $state(false);
  isFindingBooks = $state(false);
  bookSearch = $state("");
  heldBooksHeight: number | undefined = $state();

  /** The page as it comes back where Back closes the search first, which a search opened again would make take a step more. */
  withoutSearch(): SeriesView {
    const view = new SeriesView();
    view.isSummaryOpen = this.isSummaryOpen;
    view.isSummaryFolded = this.isSummaryFolded;
    view.areDetailsOpen = this.areDetailsOpen;
    return view;
  }
}
