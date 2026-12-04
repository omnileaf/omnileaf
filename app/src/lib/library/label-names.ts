import type { LibraryCategory, SeriesLabels } from "#lib/ipc/bindings.ts";
import {
  categoryStandIn,
  type NameOf,
  OWN_NAME,
  tagStandIns,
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

export function standInLabelNames(
  labels: Pick<SeriesLabels, "tags" | "suggestedTags"> | undefined,
): LabelNames {
  return {
    category: ({ id }) => categoryStandIn(id),
    draftCategory: categoryStandIn,
    tag: tagStandIns([
      ...(labels?.tags ?? []).map(({ tag }) => tag),
      ...(labels?.suggestedTags ?? []),
    ]),
  };
}
