/** An iPhone's three columns of covers, which give way to fewer once larger text needs wider covers. */
export const IPHONE_COVERS_TRACK =
  "grid-template-columns: repeat(auto-fill, minmax(max((100% - 2 * var(--spacing-md)) / 3 - 1px, var(--spacing-book-cover-min) * var(--shown-text-scale)), 1fr))";
