import { expect, test, vi } from "vitest";

import { AndroidArtwork, type ArtworkWays } from "./android-artwork.ts";

const CSS = "@layer base {}";

interface FakeWays extends ArtworkWays {
  readonly paint: () => void;
}

function fakeWays(fetchText: () => Promise<string>): FakeWays {
  const painted: (() => void)[] = [];
  return {
    fetchText,
    attach: vi.fn(),
    afterPaint: (then) => {
      painted.push(then);
    },
    report: vi.fn(),
    mark: vi.fn(),
    paint: () => {
      for (const then of painted.splice(0)) then();
    },
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

test("attaches Android's artwork only after the first paint, though fetched before it", async () => {
  const fetchText = vi.fn(() => Promise.resolve(CSS));
  const ways = fakeWays(fetchText);
  const artwork = new AndroidArtwork(ways);

  artwork.fetchFor("android");
  artwork.attachAfterFirstPaint();
  await settle();

  expect(fetchText).toHaveBeenCalledOnce();
  expect(ways.attach).not.toHaveBeenCalled();
  expect(ways.mark).toHaveBeenLastCalledWith("loading");
  ways.paint();
  await settle();
  expect(ways.attach).toHaveBeenCalledExactlyOnceWith(CSS);
  expect(ways.mark).toHaveBeenLastCalledWith("attached");
});

test("attaches Android's artwork when it arrives after the first paint", async () => {
  let arrive: (css: string) => void = () => undefined;
  const ways = fakeWays(
    () =>
      new Promise((resolve) => {
        arrive = resolve;
      }),
  );
  const artwork = new AndroidArtwork(ways);

  artwork.fetchFor("android");
  artwork.attachAfterFirstPaint();
  ways.paint();
  await settle();
  expect(ways.attach).not.toHaveBeenCalled();
  arrive(CSS);
  await settle();

  expect(ways.attach).toHaveBeenCalledExactlyOnceWith(CSS);
});

test("reports a failed fetch and lets the old shapes show, without waiting on it", async () => {
  const failure = new Error("Failed to fetch");
  const ways = fakeWays(() => Promise.reject(failure));
  const artwork = new AndroidArtwork(ways);

  artwork.fetchFor("android");
  artwork.attachAfterFirstPaint();
  ways.paint();
  await settle();

  expect(ways.report).toHaveBeenCalledWith(failure);
  expect(ways.mark).toHaveBeenLastCalledWith("missing");
  expect(ways.attach).not.toHaveBeenCalled();
});

test("fetches nothing on another platform", async () => {
  const fetchText = vi.fn(() => Promise.resolve(CSS));
  const ways = fakeWays(fetchText);
  const artwork = new AndroidArtwork(ways);

  artwork.fetchFor("ios");
  artwork.attachAfterFirstPaint();
  ways.paint();
  await settle();

  expect(fetchText).not.toHaveBeenCalled();
  expect(ways.attach).not.toHaveBeenCalled();
  expect(ways.mark).not.toHaveBeenCalled();
});
