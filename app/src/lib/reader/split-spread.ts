import type { ReadingDirection } from "#lib/ipc/bindings.ts";

import type { GuidedPanel } from "./guided-panels.ts";
import type { Size } from "./page-fit.ts";

export function isWideScan(size: Size | null | undefined): boolean {
  return size !== undefined && size !== null && size.width > size.height;
}

export function splitHalf(
  size: Size,
  index: number,
  direction: ReadingDirection,
): GuidedPanel | undefined {
  if (!isWideScan(size)) return undefined;

  const seam = Math.floor(size.width / 2);
  const right = (index === 1) !== (direction === "rightToLeft");
  return {
    size,
    rect: {
      x: right ? seam : 0,
      y: 0,
      width: right ? size.width - seam : seam,
      height: size.height,
    },
  };
}
