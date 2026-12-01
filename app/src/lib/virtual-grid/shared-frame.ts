import { ShownScales } from "#lib/page/shown-scale.ts";

type Look = (scales: ShownScales) => void;

const waiting = new Set<Look>();
let requested: number | undefined;

let running: ShownScales | undefined;

function runEveryWaitingLook(): void {
  requested = undefined;
  const scales = new ShownScales();
  running = scales;
  try {
    while (waiting.size > 0) {
      const looks = [...waiting];
      waiting.clear();
      for (const look of looks) {
        look(scales);
      }
    }
  } finally {
    running = undefined;
  }
}

export function lookInTheSharedFrame(look: Look): () => void {
  waiting.add(look);
  if (running === undefined) {
    requested ??= requestAnimationFrame(runEveryWaitingLook);
  }
  return () => {
    waiting.delete(look);
  };
}
