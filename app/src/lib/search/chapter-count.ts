/** How many chapter titles a search found: exactly, or at least as many as listed when the library stopped counting. */
export interface ChapterCount {
  readonly value: number;
  readonly isAtLeast: boolean;
}
