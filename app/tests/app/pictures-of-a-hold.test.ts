import { expect, test } from "vitest";

import { picturesOfAHold } from "./pictures-of-a-hold.ts";

const TAP_TO_TOUCH_MS = 500;

/** A screen whose fingers touch a little after they are asked to, and whose pictures each take a while. */
function screenOn(pictureMs: number): {
  readonly holds: number[];
  readonly look: Parameters<typeof picturesOfAHold>[0];
} {
  let now = 0;
  let isOver = true;
  let endsAt = 0;
  const waiting: (() => void)[] = [];
  const holds: number[] = [];
  return {
    holds,
    look: {
      now: () => now,
      hold: async (holdMs) => {
        holds.push(holdMs);
        const from = now + TAP_TO_TOUCH_MS;
        endsAt = from + holdMs;
        isOver = false;
        await new Promise<void>((resolve) => waiting.push(resolve));
        return { from, until: endsAt };
      },
      takePicture: () => {
        const startedAt = now;
        now += pictureMs;
        if (!isOver && now >= endsAt) {
          isOver = true;
          waiting.shift()?.();
        }
        return Promise.resolve(Buffer.from(String(startedAt)));
      },
    },
  };
}

test("takes the pictures of one short hold where the screen is pictured fast", async () => {
  const { look, holds } = screenOn(400);

  const pictures = await picturesOfAHold(look);

  expect(holds).toEqual([3000]);
  expect(pictures.length).toBeGreaterThanOrEqual(2);
});

test("holds for longer until two pictures fit where the screen is pictured slowly", async () => {
  const { look, holds } = screenOn(2000);

  const pictures = await picturesOfAHold(look);

  expect(holds).toEqual([3000, 6000]);
  expect(pictures.length).toBeGreaterThanOrEqual(2);
});

test("does not count a picture begun before the fingers touched or ended after they left", async () => {
  const { look, holds } = screenOn(1500);

  const pictures = await picturesOfAHold(look);

  expect(holds).toEqual([3000, 6000]);
  expect(pictures.slice(0, 3).map(String)).toEqual(["0", "1500", "3000"]);
});

test("says that no hold was long enough", async () => {
  const { look } = screenOn(60_000);

  await expect(picturesOfAHold(look)).rejects.toThrow(
    "no hold of up to 24000 ms was long enough for 2 pictures of the screen",
  );
});
