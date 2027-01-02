const LEAST_PICTURES = 2;
const HOLDS_MS = [3000, 6000, 12_000, 24_000] as const;

interface Span {
  readonly from: number;
  readonly until: number;
}

interface Look {
  readonly now: () => number;
  /** Holds the fingers on the screen for as long as asked and tells when they rested there. */
  readonly hold: (holdMs: number) => Promise<Span>;
  readonly takePicture: () => Promise<Buffer>;
}

interface Picture extends Span {
  readonly screen: Buffer;
}

/** Every picture taken as the fingers came, held and left, where a slow machine that took fewer than two wholly within the hold has them hold again for twice as long. */
export async function picturesOfAHold({
  now,
  hold,
  takePicture,
}: Look): Promise<readonly Buffer[]> {
  const pictures: Buffer[] = [];
  for (const holdMs of HOLDS_MS) {
    const released = new AbortController();
    const held = hold(holdMs).finally(() => {
      released.abort();
    });
    const taken: Picture[] = [];
    while (!released.signal.aborted) {
      const from = now();
      const screen = await takePicture();
      taken.push({ from, until: now(), screen });
    }
    const { from, until } = await held;
    const within = taken.filter(
      (picture) => picture.from >= from && picture.until <= until,
    );
    pictures.push(...taken.map(({ screen }) => screen));
    if (within.length >= LEAST_PICTURES) {
      return pictures;
    }
  }
  throw new Error(
    `no hold of up to ${String(HOLDS_MS.at(-1))} ms was long enough for ${String(LEAST_PICTURES)} pictures of the screen`,
  );
}
