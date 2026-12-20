export const SPINNER_DELAY_MS = 100;

export function showWhenSlow(content: HTMLElement): () => void {
  content.hidden = true;
  const waiting = setTimeout(() => {
    content.hidden = false;
  }, SPINNER_DELAY_MS);
  return () => {
    clearTimeout(waiting);
  };
}
