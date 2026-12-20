const NOTICE_REGION = "data-notice-region";
/** Marks a control drawn above every overlay that must not count as a tap outside one, such as the report's Capture. */
export const KEEPS_OVERLAYS_OPEN = "data-keeps-overlays-open";

export const MARKS_NOTICE_REGION = { [NOTICE_REGION]: "" } as const;

/** bits-ui turns off pointer events on the body while a modal is open, so a notice drawn above one takes them back. */
export const TAKES_TAPS_ABOVE_MODALS = "pointer-events-auto";

function isOnNotice(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(`[${NOTICE_REGION}], [${KEEPS_OVERLAYS_OPEN}]`) !== null
  );
}

export function keepsOpenOnNotices(
  onInteractOutside: ((event: PointerEvent) => void) | undefined,
): (event: PointerEvent) => void {
  return (event) => {
    if (isOnNotice(event.target)) {
      event.preventDefault();
      return;
    }
    onInteractOutside?.(event);
  };
}
