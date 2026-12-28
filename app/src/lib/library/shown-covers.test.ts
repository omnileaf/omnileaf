import { afterEach, expect, test, vi } from "vitest";

import { REMEMBERED_COVERS_LIMIT, ShownCovers } from "./shown-covers";

const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>')}`;

async function load(source: string): Promise<void> {
  const picture = new Image();
  picture.src = source;
  await picture.decode();
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("holds a cover the app has drawn and the browser still has", async () => {
  const covers = new ShownCovers();
  await load(PICTURE);

  covers.note(PICTURE);

  expect(covers.isHeld(PICTURE)).toBe(true);
});

test("asks the browser for no cover the app has never drawn", () => {
  const asked = vi.spyOn(HTMLImageElement.prototype, "src", "set");

  expect(new ShownCovers().isHeld(PICTURE)).toBe(false);

  expect(asked).not.toHaveBeenCalled();
});

test("holds no cover the browser has let go of or cannot read", () => {
  const covers = new ShownCovers();
  covers.note("/covers/let-go");
  covers.note("data:,broken");

  expect(covers.isHeld("/covers/let-go")).toBe(false);
  expect(covers.isHeld("data:,broken")).toBe(false);
});

test("forgets the cover drawn longest ago past its limit", async () => {
  const covers = new ShownCovers();
  await load(PICTURE);
  covers.note(PICTURE);

  for (let cover = 0; cover < REMEMBERED_COVERS_LIMIT; cover += 1) {
    covers.note(`/covers/${String(cover)}`);
  }

  expect(covers.isHeld(PICTURE)).toBe(false);
});

test("knows the cover last drawn for an owner until it is forgotten", () => {
  const covers = new ShownCovers();
  covers.note("/covers/old", "series:one");
  covers.note("/covers/new", "series:one");
  covers.note("/covers/other", "series:two");

  expect(covers.latestOf("series:one")).toBe("/covers/new");
  expect(covers.latestOf("series:three")).toBeUndefined();

  for (let cover = 0; cover < REMEMBERED_COVERS_LIMIT; cover += 1) {
    covers.note(`/covers/${String(cover)}`);
  }

  expect(covers.latestOf("series:one")).toBeUndefined();
});
