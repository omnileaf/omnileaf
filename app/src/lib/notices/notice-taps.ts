const NOTICE_REGION = "data-notice-region";

export const MARKS_NOTICE_REGION = { [NOTICE_REGION]: "" } as const;

/** bits-ui turns off pointer events on the body while a modal is open, so a notice drawn above one takes them back. */
export const TAKES_TAPS_ABOVE_MODALS = "pointer-events-auto";

function isOnNotice(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(`[${NOTICE_REGION}]`) !== null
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
