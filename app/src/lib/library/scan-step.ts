export type ScanStep =
  | { readonly kind: "finding"; readonly found: number }
  | {
      readonly kind: "reading";
      readonly scanned: number;
      readonly total: number;
    };
