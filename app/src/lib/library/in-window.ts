/** Whether any of a box is inside the window, where it can be seen. */
export function isInWindow(box: DOMRect): boolean {
  return (
    box.width > 0 &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < innerHeight &&
    box.left < innerWidth
  );
}
