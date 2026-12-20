import type { NumberedName, StandInKind } from "#lib/ipc/bindings.ts";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";

interface Kept {
  readonly series?: readonly NumberedName[];
  readonly people?: readonly NumberedName[];
  readonly folders?: readonly NumberedName[];
  readonly files?: readonly NumberedName[];
  readonly tags?: readonly NumberedName[];
  readonly categories?: readonly NumberedName[];
  readonly servers?: readonly NumberedName[];
}

const KINDS = {
  series: "series",
  people: "person",
  folders: "folder",
  files: "file",
  tags: "tag",
  categories: "category",
  servers: "server",
} as const satisfies Record<keyof Kept, StandInKind>;

export function keepStandIns(kept: Kept): void {
  standInNumbers.forget();
  standInNumbers.take(
    Object.entries(kept).map(([list, numbers]) => ({
      kind: KINDS[list as keyof Kept],
      numbers: [...(numbers as readonly NumberedName[])],
    })),
  );
}

export function forgetStandIns(): void {
  standInNumbers.forget();
}
