import { ShownScales } from "#lib/page/shown-scale.ts";

type Look = (scales: ShownScales) => void;

const waiting = new Set<Look>();
let requested: number | undefined;

function runEveryWaitingLook(): void {
  requested = undefined;
  const looks = [...waiting];
  waiting.clear();
  const scales = new ShownScales();
  for (const look of looks) {
    look(scales);
  }
}

export function lookInTheSharedFrame(look: Look): () => void {
  waiting.add(look);
  requested ??= requestAnimationFrame(runEveryWaitingLook);
  return () => {
    waiting.delete(look);
  };
}
