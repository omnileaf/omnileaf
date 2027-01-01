/** How long a page may take before a spinner says it's on its way, so a quick one never flashes one. */
export const SPINNER_DELAY_MS = 100;
/** How long a turn keeps what it leaves on screen while what it turns to isn't there yet. */
export const LONGEST_TURN_WAIT_MS = 250;

export function showWhenSlow(
  content: HTMLElement,
  delayMs = SPINNER_DELAY_MS,
): () => void {
  content.hidden = true;
  const waiting = setTimeout(() => {
    content.hidden = false;
  }, delayMs);
  return () => {
    clearTimeout(waiting);
  };
}
