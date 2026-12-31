export type BooksControls =
  | {
      readonly kind: "own";
      /** What the reader should know of the list, under its controls. */
      readonly note?: string | undefined;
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
    };

export const OWN_CONTROLS: BooksControls = { kind: "own" };
