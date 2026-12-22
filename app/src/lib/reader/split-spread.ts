import type { GuidedPanel } from "./guided-panels.ts";
import type { Size } from "./page-fit.ts";

export function splitHalf(
  size: Size,
  index: number,
  reversed: boolean,
): GuidedPanel | undefined {
  if (size.width <= size.height || size.width < 2) return undefined;

  const seam = Math.floor(size.width / 2);
  const right = (index === 1) !== reversed;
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
