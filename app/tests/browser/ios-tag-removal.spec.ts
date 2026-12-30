import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  settle,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import { handOn, type Hand } from "./touch-finger.ts";

const FINGER = 1;
const EDGE_PX = 30;
const ALONG = [60, 150, 290] as const;
const TAGS: readonly LibraryTag[] = [
  { name: "Mystery", seriesCount: 4 },
  { name: "Seinen", seriesCount: 1 },
  { name: "Slice of life", seriesCount: 12 },
];
const SEINEN_SERIES = ["0190a3e4-0000-8000-8000-000000000004"];

let tags: LibraryTag[] = [];
let removed: string[] = [];
let labelled: Parameters<FakeBackend["labelSeries"]>[] = [];
let removal: Promise<void> = Promise.resolve();

test.beforeEach(({ page, hasTouch, platform }) => {
  skipUnlessPhone(page, hasTouch);
  test.skip(platform === "android", "iPhone rows swipe");
  tags = [...TAGS];
  removed = [];
  labelled = [];
  removal = Promise.resolve();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    libraryTags: () => tags,
    removeLibraryTag: async (tag) => {
      removed.push(tag);
      await removal;
      tags = tags.filter((one) => one.name !== tag);
      return SEINEN_SERIES;
    },
    labelSeries: (...asked) => {
      labelled.push(asked);
      return null;
    },
  },
});

function rowOf(page: Page, tag: string): Locator {
  return page
    .getByRole("list", { name: "Tags" })
    .getByRole("listitem")
    .filter({ hasText: tag });
}

async function openTags(page: Page): Promise<void> {
  await page.goto("/settings/library/tags");
  await expect(rowOf(page, "Seinen")).toBeVisible();
  await settle(rowOf(page, "Seinen"));
}

/** Swipes a row all the way toward its start and leaves the finger down. */
async function swipeAndHold(hand: Hand, row: Locator): Promise<void> {
  const { x, y, width, height } = await boxOf(row);
  const start = { x: x + width - EDGE_PX, y: y + height / 2 };
  await hand.down(FINGER, start);
  for (const along of ALONG) {
    await hand.move(FINGER, { x: start.x - along, y: start.y });
  }
}

test("keeps the tag below one that goes away under the finger", async ({
  page,
  browserName,
}) => {
  await openTags(page);
  const hand = await handOn(page, browserName);
  await swipeAndHold(hand, rowOf(page, "Seinen"));

  tags = tags.filter(({ name }) => name !== "Seinen");
  await emitFakeEvent(page, "library-changed");
  await expect(rowOf(page, "Seinen")).toHaveCount(0);
  await hand.up(FINGER);

  await expect(rowOf(page, "Slice of life")).toBeVisible();
  await settle(rowOf(page, "Slice of life"));
  expect(removed).toEqual([]);
});

test("brings a tag swiped twice while it was being deleted back on its series", async ({
  page,
  browserName,
}) => {
  const deleting = Promise.withResolvers<undefined>();
  removal = deleting.promise;
  await openTags(page);
  const hand = await handOn(page, browserName);
  for (let swipe = 0; swipe < 2; swipe += 1) {
    await swipeAndHold(hand, rowOf(page, "Seinen"));
    await hand.up(FINGER);
    await expect.poll(() => removed.length).toBeGreaterThan(0);
  }

  deleting.resolve(undefined);
  await expect(rowOf(page, "Seinen")).toHaveCount(0);
  const undo = page.getByRole("button", { name: "Undo" });
  await settle(undo);
  await undo.click();

  await expect
    .poll(() => labelled)
    .toEqual([
      [SEINEN_SERIES, expect.objectContaining({ tagsAdded: ["Seinen"] })],
    ]);
  expect(removed).toEqual(["Seinen"]);
});
