export type DetailEditing =
  | { readonly kind: "offered"; readonly onEdit: () => void }
  | { readonly kind: "comingSoon" }
  | { readonly kind: "hidden" };

export interface DetailEditingState {
  readonly keepsEdits: boolean;
  readonly usesStandIns: boolean;
}

export function offersNameEditing(usesStandIns: boolean): boolean {
  return !usesStandIns;
}

export function detailEditing(
  { keepsEdits, usesStandIns }: DetailEditingState,
  onEdit: () => void,
): DetailEditing {
  if (!offersNameEditing(usesStandIns)) {
    return { kind: "hidden" };
  }
  return keepsEdits ? { kind: "offered", onEdit } : { kind: "comingSoon" };
}
