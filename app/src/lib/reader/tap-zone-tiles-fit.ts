/** Says whether the longest words fit on one line beside their icon in every tile, now and whenever the tiles or the words change size. */
export function followTilesFit(
  tiles: HTMLElement,
  ruler: HTMLElement,
  onFit: (doFit: boolean) => void,
): () => void {
  const fit = (): void => {
    const needed = widthsOf(ruler);
    const room = widthsOf(tiles);
    if (needed.length > 0 && room.length > 0) {
      onFit(Math.max(...needed) <= Math.min(...room));
    }
  };
  let frame = 0;
  const resizes = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  });
  fit();
  for (const element of [tiles, ...ruler.children]) {
    resizes.observe(element);
  }
  return () => {
    resizes.disconnect();
    cancelAnimationFrame(frame);
  };
}

function widthsOf(list: HTMLElement): number[] {
  return [...list.children].map((child) => child.getBoundingClientRect().width);
}
