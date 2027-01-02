import type { BooksHeading } from "./books-heading";

export type BooksControls =
  | {
      readonly kind: "own";
      /** What the reader should know of the list, under its controls. */
      readonly note?: string | undefined;
      /** What the list holds, in place of the whole series' count. */
      readonly heading?: BooksHeading | undefined;
      /** What the row with the search and sort buttons says, in place of the count alone. */
      readonly countLine?: string | undefined;
      /** What the search button is called, where the list holds one kind of book. */
      readonly findLabel?: string | undefined;
    }
  | {
      readonly kind: "above";
      readonly headingId: string;
      readonly search: string;
      readonly onSearch: (search: string) => void;
    }
  | {
      readonly kind: "beside";
      readonly search: string;
      readonly onClearSearch: () => void;
      readonly heading?: BooksHeading | undefined;
    };

export const OWN_CONTROLS: BooksControls = { kind: "own" };
