/** What the reader has opened and typed on a series page, which the page's height and so its scroll place depend on. */
export class SeriesView {
  isSummaryOpen = $state(false);
  isSummaryFolded = $state(false);
  areDetailsOpen = $state(false);
  isFindingBooks = $state(false);
  bookSearch = $state("");
  heldBooksHeight: number | undefined = $state();
}
