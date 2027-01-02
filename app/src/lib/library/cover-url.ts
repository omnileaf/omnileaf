import type { LibrarySeries } from "#lib/ipc/bindings.ts";
import { omniUrl } from "#lib/omni/omni-url.ts";

import type { ShownCover } from "./series-look.ts";

export type CoverPath = NonNullable<LibrarySeries["cover"]>;

export type CoverUrl = (path: CoverPath) => string;

export const coverUrl: CoverUrl = omniUrl;

export function pictureOf(cover: ShownCover): string | undefined {
  return cover.kind === "picture" ? coverUrl(cover.path) : undefined;
}
