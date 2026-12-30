import type { LibrarySeries, Platform } from "#lib/ipc/bindings.ts";

import { coverTileLook } from "./cover-tile";

export function isNotConnected(
  series: Pick<LibrarySeries, "isConnected">,
  platform: Platform,
): boolean {
  return (
    !series.isConnected && coverTileLook(platform).notConnected !== undefined
  );
}

export function marksBooksNotConnected(platform: Platform): boolean {
  return platform === "android" || platform === "ios";
}

export function marksQuickOpenNotConnected(platform: Platform): boolean {
  return platform === "android";
}
