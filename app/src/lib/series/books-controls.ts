import type { BooksHeading } from "./books-heading";

export type BooksControls =
  | {
      readonly kind: "own";
      /** What the reader should know of the list, under its controls. */
      readonly note?: string | undefined;
      /** What the list holds, in place of the whole series' count. */
      readonly heading?: BooksHeading | undefined;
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
