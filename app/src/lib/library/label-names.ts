import type { LibraryCategory, SeriesLabels } from "#lib/ipc/bindings.ts";
import { categoryStandIn, tagStandIn } from "#lib/screenshot-mode/stand-ins.ts";

export interface LabelNames {
  category(category: LibraryCategory): string;
  tag(tag: string): string;
}

export const REAL_LABEL_NAMES: LabelNames = {
  category: ({ name }) => name,
  tag: (tag) => tag,
};

export function standInLabelNames(
  labels: Pick<SeriesLabels, "tags" | "suggestedTags"> | undefined,
): LabelNames {
  const known = [
    ...(labels?.tags ?? []).map(({ tag }) => tag),
    ...(labels?.suggestedTags ?? []),
  ];
  const standIns = new Map(
    known.map((tag, position) => [tag, tagStandIn(position)]),
  );
  return {
    category: ({ id }) => categoryStandIn(id),
    tag: (tag) => standIns.get(tag) ?? tag,
  };
}
