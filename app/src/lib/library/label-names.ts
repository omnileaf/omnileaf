import type { LibraryCategory } from "#lib/ipc/bindings.ts";
import {
  categoryStandIn,
  DRAFT_CATEGORY_STAND_IN,
  type NameOf,
  OWN_NAME,
  tagStandIn,
} from "#lib/screenshot-mode/stand-ins.ts";

export interface LabelNames {
  category(category: LibraryCategory): string;
  readonly draftCategory: NameOf;
  readonly tag: NameOf;
}

export const REAL_LABEL_NAMES: LabelNames = {
  category: ({ name }) => name,
  draftCategory: OWN_NAME,
  tag: OWN_NAME,
};

export function standInLabelNames(): LabelNames {
  return {
    category: ({ id }) => categoryStandIn(id),
    draftCategory: DRAFT_CATEGORY_STAND_IN,
    tag: tagStandIn,
  };
}
