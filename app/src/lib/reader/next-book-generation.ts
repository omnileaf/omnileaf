const MICROSECONDS_PER_MILLISECOND = 1000;

let generation = 0;

export function nextBookGeneration(): string {
  const now = Math.floor(
    (performance.timeOrigin + performance.now()) * MICROSECONDS_PER_MILLISECOND,
  );
  generation = Math.max(now, generation + 1);
  return String(generation);
}
