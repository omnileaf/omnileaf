import type { LibraryTag } from "#lib/ipc/bindings.ts";
import { tagStandIn } from "#lib/screenshot-mode/stand-ins.ts";

export type ShownTag = LibraryTag & { readonly label: string };

export function shownTags(
  tags: readonly LibraryTag[],
  usesStandIns: boolean,
): ShownTag[] {
  return tags.map((tag, position) => ({
    ...tag,
    label: usesStandIns ? tagStandIn(position) : tag.name,
  }));
}
