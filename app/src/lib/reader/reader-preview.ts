/** Scale the viewport as one layer so a preview never reflows a strip or resets a panned page. */
export function previewTransform(
  height: number,
  sheet: number,
  safeTop: number,
): string | undefined {
  if (height <= 0 || sheet <= 0) {
    return undefined;
  }
  const scale = Math.max(0, height - sheet - safeTop) / height;
  const shift = (safeTop - sheet) / 2;
  return `translateY(${String(shift)}px) scale(${String(scale)})`;
}
