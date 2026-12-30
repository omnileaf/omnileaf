/** Keeps a field whole in a scroller too short for its label and hint, which wait out of sight instead of being cut through a line; takes the label, the field's holder and the hints in that order. */
export function keepsFieldWhole(scroller: HTMLElement): () => void {
  const [label, holder] = scroller.children;
  if (!(label instanceof HTMLElement) || !(holder instanceof HTMLElement)) {
    throw new Error("the scroller needs a label and a field's holder");
  }
  const place = (): void => {
    holder.style.minBlockSize = "";
    if (scroller.scrollHeight <= scroller.clientHeight) {
      return;
    }
    const { paddingBlockStart } = getComputedStyle(scroller);
    const edge = Number.parseFloat(paddingBlockStart);
    const inside = scroller.clientHeight - 2 * edge;
    const underLabel = holder.offsetTop - label.offsetTop;
    const keepsLabel = underLabel + holder.offsetHeight <= inside;
    holder.style.minBlockSize = `${String(keepsLabel ? inside - underLabel : inside)}px`;
    const around = (scroller.clientHeight - holder.offsetHeight) / 2;
    scroller.scrollTop = keepsLabel ? 0 : underLabel + edge - around;
  };
  const observer = new ResizeObserver(place);
  observer.observe(scroller);
  for (const part of scroller.children) {
    if (part !== holder) {
      observer.observe(part);
    }
  }
  return () => {
    observer.disconnect();
  };
}
