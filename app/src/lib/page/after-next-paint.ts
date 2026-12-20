export function afterNextPaint(then: () => void): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      then();
    });
  });
}
