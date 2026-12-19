export type ScanStep =
  | { readonly kind: "finding"; readonly found: number | null }
  | {
      readonly kind: "reading";
      readonly scanned: number | null;
      readonly total: number | null;
    };
