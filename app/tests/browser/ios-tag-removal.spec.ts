import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  settle,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import { expectNoRowPushedAside } from "./swiped-rows.ts";
import { handOn, type Hand } from "./touch-finger.ts";

const FINGER = 1;
const EDGE_PX = 30;
const ALONG = [60, 150, 290] as const;
const BELOW_PX = 60;
const TAGS = [
  { name: "Mystery", seriesCount: 4 },
  { name: "Seinen", seriesCount: 1 },
  { name: "Slice of life", seriesCount: 12 },
] as const satisfies readonly LibraryTag[];
const REREADS: readonly {
  readonly finding: string;
  readonly tags: readonly LibraryTag[];
}[] = [
  { finding: "the same tags", tags: TAGS },
  {
    finding: "another tag on more series",
    tags: TAGS.map((tag) =>
      tag.name === "Mystery" ? { ...tag, seriesCount: 5 } : tag,
    ),
  },
  {
    finding: "a new tag above it",
    tags: [{ name: "Action", seriesCount: 1 }, ...TAGS],
  },
];
const OTHER_ORDERS = [
  ["Mystery", "Slice of life", "Seinen"],
  ["Seinen", "Mystery", "Slice of life"],
  ["Seinen", "Slice of life", "Mystery"],
  ["Slice of life", "Mystery", "Seinen"],
  ["Slice of life", "Seinen", "Mystery"],
] as const;
const SEINEN_SERIES = ["0190a3e4-0000-8000-8000-000000000004"];

let tags: LibraryTag[] = [];
let reads = 0;
let removed: string[] = [];
let labelled: Parameters<FakeBackend["labelSeries"]>[] = [];
let removal: Promise<void> = Promise.resolve();

test.beforeEach(({ page, hasTouch, platform }) => {
  skipUnlessPhone(page, hasTouch);
  test.skip(platform === "android", "iPhone rows swipe");
  tags = [...TAGS];
  reads = 0;
  removed = [];
  labelled = [];
  removal = Promise.resolve();
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    libraryTags: () => {
      reads += 1;
      return tags;
    },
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

async function readAgain(
  page: Page,
  found: readonly LibraryTag[],
): Promise<void> {
  const before = reads;
  tags = [...found];
  await emitFakeEvent(page, "library-changed");
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(
    page.getByRole("list", { name: "Tags" }).getByRole("listitem"),
  ).toContainText(found.map(({ name }) => name));
  await framesPassed(page);
}

for (const { finding, tags: found } of REREADS) {
  test(`deletes the tag swiped while the list is read again and has ${finding}`, async ({
    page,
    browserName,
  }) => {
    await openTags(page);
    const hand = await handOn(page, browserName);
    await swipeAndHold(hand, rowOf(page, "Seinen"));

    await readAgain(page, found);
    await hand.up(FINGER);

    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    expect(removed).toEqual(["Seinen"]);
  });
}

for (const order of OTHER_ORDERS) {
  test(`takes no other tag when the list turns to ${order.join(", ")} under the finger`, async ({
    page,
    browserName,
  }) => {
    await openTags(page);
    const hand = await handOn(page, browserName);
    await swipeAndHold(hand, rowOf(page, "Seinen"));

    await readAgain(
      page,
      TAGS.toSorted(
        (one, other) => order.indexOf(one.name) - order.indexOf(other.name),
      ),
    );
    await hand.up(FINGER);

    await settle(page.getByRole("list", { name: "Tags" }));
    await framesPassed(page);
    expect(removed.filter((tag) => tag !== "Seinen")).toEqual([]);
  });
}

for (const order of OTHER_ORDERS) {
  test(`puts the tag back when the list turns to ${order.join(", ")} and the finger lifts below it, and takes the next swipe`, async ({
    page,
    browserName,
  }) => {
    await openTags(page);
    const hand = await handOn(page, browserName);
    await swipeAndHold(hand, rowOf(page, "Seinen"));
    await readAgain(
      page,
      TAGS.toSorted(
        (one, other) => order.indexOf(one.name) - order.indexOf(other.name),
      ),
    );
    const list = page.getByRole("list", { name: "Tags" });
    const { x, y, height } = await boxOf(list);

    await hand.move(FINGER, {
      x: x + EDGE_PX,
      y: y + height + BELOW_PX,
    });
    await hand.up(FINGER);

    await expectNoRowPushedAside(list);
    await swipeAndHold(hand, rowOf(page, "Mystery"));
    await hand.up(FINGER);
    await expect
      .poll(() => removed.filter((tag) => tag !== "Seinen"))
      .toEqual(["Mystery"]);
  });
}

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
