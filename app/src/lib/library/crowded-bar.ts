import type { Attachment } from "svelte/attachments";

/** Tells whether a bar's words need more width than there is, trying the words again each time that width or the bar itself changes. */
export function followsCrowding(
  tell: (isCrowded: boolean) => void,
): Attachment<HTMLElement> {
  return (bar) => {
    const measure = (): void => {
      tell(false);
      tell(bar.scrollWidth > bar.clientWidth);
    };
    const resizes = new ResizeObserver(measure);
    resizes.observe(bar);
    if (bar.parentElement !== null) {
      resizes.observe(bar.parentElement);
    }
    return () => {
      resizes.disconnect();
    };
  };
}
