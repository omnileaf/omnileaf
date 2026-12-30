import type { Attachment } from "svelte/attachments";

/** Lays a notice out as it comes in, and again a frame after its size or its words change. */
export function laysOutAgain(
  layOut: (notice: HTMLElement) => void,
): Attachment<HTMLElement> {
  return (notice) => {
    let frame: number | undefined;
    const layOutNextFrame = (): void => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
      frame = requestAnimationFrame(() => {
        frame = undefined;
        layOut(notice);
      });
    };
    layOut(notice);
    const resizes = new ResizeObserver(layOutNextFrame);
    resizes.observe(notice);
    const edits = new MutationObserver(layOutNextFrame);
    edits.observe(notice, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    return () => {
      resizes.disconnect();
      edits.disconnect();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  };
}
