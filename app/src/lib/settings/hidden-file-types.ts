import type { FileType } from "#lib/ipc/bindings.ts";
import { joinedList } from "#lib/language/joined-list.ts";
import { fileTypeLabel } from "#lib/reader/file-types.ts";

export function hiddenTypesSummary(
  types: readonly FileType[],
): string | undefined {
  return types.length === 0 ? undefined : joinedList(types.map(fileTypeLabel));
}
