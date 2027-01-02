import type { Attachment } from "svelte/attachments";

const EDGES = { top: "0 0 auto", foot: "auto 0 0" } as const;

/** Stands a bar across one end of the window, telling of its room as `tells` does, until the returned function takes it away. */
export function barOnScreen(
  edge: keyof typeof EDGES,
  heightPx: number,
  tells: Attachment<HTMLElement>,
): () => void {
  const bar = document.createElement("div");
  bar.style.cssText = `position: fixed; inset: ${EDGES[edge]}; height: ${String(heightPx)}px; pointer-events: none`;
  document.body.append(bar);
  const stop = tells(bar);
  return () => {
    stop?.();
    bar.remove();
  };
}
