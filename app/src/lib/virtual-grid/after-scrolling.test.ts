import { beforeEach, expect, onTestFinished, test } from "vitest";

import { afterScrolling, followScrolling } from "./after-scrolling";

const RESTED_MS = 300;

function rested(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, RESTED_MS);
  });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

function scroll(): void {
  document.dispatchEvent(new Event("scroll"));
}

beforeEach(async () => {
  followScrolling();
  await rested();
});

test("works at once on a page at rest", () => {
  let done = 0;

  afterScrolling(() => {
    done += 1;
  });

  expect(done).toBe(1);
});

test("waits with the work until a scrolling page has come to rest", async () => {
  let done = 0;
  scroll();

  afterScrolling(() => {
    done += 1;
  });
  const whileScrolling = done;

  await expect.poll(() => done).toBe(1);
  expect(whileScrolling).toBe(0);
});

test("does one piece of the work it waited with a frame", async () => {
  let isFollowed = true;
  onTestFinished(() => {
    isFollowed = false;
  });
  let frame = 0;
  const countFrames = (): void => {
    frame += 1;
    if (isFollowed) {
      requestAnimationFrame(countFrames);
    }
  };
  requestAnimationFrame(countFrames);
  const doneIn: number[] = [];
  scroll();

  for (let piece = 0; piece < 4; piece += 1) {
    afterScrolling(() => {
      doneIn.push(frame);
    });
  }

  await expect.poll(() => doneIn).toHaveLength(4);
  expect(new Set(doneIn).size).toBe(4);
});

test("stops with work left once the page scrolls again, and goes on after it", async () => {
  const done: number[] = [];
  scroll();
  for (let piece = 0; piece < 3; piece += 1) {
    afterScrolling(() => {
      done.push(piece);
      if (piece === 0) {
        scroll();
      }
    });
  }

  await expect.poll(() => done).toHaveLength(1);
  await nextFrame();
  await nextFrame();
  const afterScrollingAgain = done.length;

  expect(afterScrollingAgain).toBe(1);
  await expect.poll(() => done).toEqual([0, 1, 2]);
});

test("leaves out work that was called off", async () => {
  const done: string[] = [];
  scroll();
  const callOff = afterScrolling(() => {
    done.push("called off");
  });
  afterScrolling(() => {
    done.push("wanted");
  });

  callOff();

  await expect.poll(() => done).toEqual(["wanted"]);
});
