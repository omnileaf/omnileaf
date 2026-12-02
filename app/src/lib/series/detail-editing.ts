export type DetailEditing =
  | { readonly kind: "offered"; readonly onEdit: () => void }
  | { readonly kind: "comingSoon" }
  | { readonly kind: "hidden" };

export interface DetailEditingState {
  readonly keepsEdits: boolean;
  readonly usesStandIns: boolean;
}

export function detailEditing(
  { keepsEdits, usesStandIns }: DetailEditingState,
  onEdit: () => void,
): DetailEditing {
  if (usesStandIns) {
    return { kind: "hidden" };
  }
  return keepsEdits ? { kind: "offered", onEdit } : { kind: "comingSoon" };
}
