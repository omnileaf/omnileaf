import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { tellScansReplaced } from "./fake-folder-scans.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  LARGEST_TEXT_SCALE,
  rescanning,
  setTextScale,
  settle,
  skipUnlessPhone,
  test,
} from "./fixtures.ts";
import { expectNoRowPushedAside } from "./swiped-rows.ts";
import { handOn, type Hand, type Point } from "./touch-finger.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
};
const FIRST = "Sample Comics";
const SECOND = "Sample Library";
const THIRD = "Sample Manga";
const LINKED = [FIRST, SECOND, THIRD].map((name, index): WireFolder => ({
  id: String(index + 2),
  kind: "linked",
  name,
  location: `/media/${name}`,
  isAvailable: true,
}));
const FOREFINGER = 1;
const THUMB = 2;
const STEPS = 10;
const EDGE_PX = 30;
const FULL_SWIPE = 0.8;
const NUDGE_PX = 30;
const JUST_PAST_REMOVE_PX = 10;
const PAST_MARGIN_PX = 60;

let linked: WireFolder[] = [];
let rescanned: string[] = [];
let reads = 0;

test.beforeEach(({ page, hasTouch, platform }) => {
  skipUnlessPhone(page, hasTouch);
  test.skip(platform === "android", "iPhone rows swipe");
  linked = [...LINKED];
  rescanned = [];
  reads = 0;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    libraryFolders: () => {
      reads += 1;
      return { folders: [HOME, ...linked], next: null };
    },
    removeLibraryFolder: (id) => {
      linked = linked.filter((folder) => folder.id !== id);
      return null;
    },
    libraryFolderBookCount: () => 42,
    rescanLibraryFolder: rescanning((id) => {
      rescanned.push(id);
      return { id, name: SECOND, outcome: { kind: "foundEmpty" } };
    }),
  },
});

function rows(page: Page): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("listitem")
    .filter({ hasText: "Sample" });
}

function swipedOf(page: Page, folder: string): Locator {
  return rows(page).filter({ hasText: folder }).locator("[data-swiped]");
}

function removeOf(page: Page, folder: string): Locator {
  return page
    .getByRole("region", { name: "Folders" })
    .getByRole("button", { name: `Remove ${folder}` });
}

async function openFolders(page: Page): Promise<void> {
  await page.goto("/settings/library");
  await expect(rows(page)).toHaveCount(LINKED.length);
  await centreRows(page);
}

async function centreRows(page: Page): Promise<void> {
  await swipedOf(page, SECOND).evaluate((row) => {
    row.scrollIntoView({ block: "center" });
  });
}

async function readFoldersAgain(
  page: Page,
  found: readonly WireFolder[],
): Promise<void> {
  const before = reads;
  linked = [...found];
  await tellScansReplaced();
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(rows(page)).toContainText(found.map(({ name }) => name));
  await framesPassed(page);
}

interface Row {
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly middle: number;
}

async function rowOf(page: Page, folder: string): Promise<Row> {
  const row = rows(page).filter({ hasText: folder });
  await settle(row);
  const { x, y, width, height } = await boxOf(row);
  return { left: x, right: x + width, width, middle: y + height / 2 };
}

async function draw(
  hand: Hand,
  finger: number,
  from: Point,
  to: Point,
): Promise<void> {
  for (let step = 1; step <= STEPS; step += 1) {
    await hand.move(finger, {
      x: from.x + ((to.x - from.x) * step) / STEPS,
      y: from.y + ((to.y - from.y) * step) / STEPS,
    });
  }
}

async function swipe(hand: Hand, from: Point, to: Point): Promise<void> {
  await hand.down(FOREFINGER, from);
  await draw(hand, FOREFINGER, from, to);
  await hand.up(FOREFINGER);
}

async function swipeTowardStart(
  page: Page,
  hand: Hand,
  folder: string,
  across: (row: Row) => number,
): Promise<void> {
  const row = await rowOf(page, folder);
  const from = { x: row.right - EDGE_PX, y: row.middle };
  await swipe(hand, from, { x: from.x - across(row), y: row.middle });
}

const share =
  (part: number) =>
  ({ width }: Row): number =>
    width * part;

function removalNotice(page: Page): Locator {
  return page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem")
    .filter({ hasText: "removed" });
}

/** Two removals in a row are told in one notice, so a notice naming this folder alone means no other went before it. */
async function expectRemovedAlone(page: Page, folder: string): Promise<void> {
  await expect(removalNotice(page)).toContainText(`${folder} removed`);
  await expect(rows(page)).toHaveCount(LINKED.length - 1);
}

async function expectNothingRemovedBefore(
  page: Page,
  hand: Hand,
  folder: string,
): Promise<void> {
  await swipeTowardStart(page, hand, folder, share(FULL_SWIPE));
  await expectRemovedAlone(page, folder);
}

test.describe("a linked folder's row on an iPhone", { tag: "@native" }, () => {
  test("goes on a full swipe toward its start, and comes back with Undo", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);

    await swipeTowardStart(page, hand, SECOND, share(FULL_SWIPE));

    await expectRemovedAlone(page, SECOND);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows(page)).toHaveCount(LINKED.length);
  });

  test("goes when swiped while the folders are read again", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, SECOND);
    const from = { x: row.right - EDGE_PX, y: row.middle };
    await hand.down(FOREFINGER, from);
    await draw(hand, FOREFINGER, from, {
      x: from.x - row.width * FULL_SWIPE,
      y: row.middle,
    });

    await readFoldersAgain(page, LINKED);
    await hand.up(FOREFINGER);

    await expectRemovedAlone(page, SECOND);
  });

  test("stays when another folder's row takes its place under the finger", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, SECOND);
    const from = { x: row.right - EDGE_PX, y: row.middle };
    await hand.down(FOREFINGER, from);
    await draw(hand, FOREFINGER, from, {
      x: from.x - row.width * FULL_SWIPE,
      y: row.middle,
    });

    await readFoldersAgain(page, LINKED.toReversed());
    await readFoldersAgain(
      page,
      [THIRD, FIRST, SECOND].flatMap((name) =>
        LINKED.filter((folder) => folder.name === name),
      ),
    );
    await hand.up(FOREFINGER);

    await settle(page.getByRole("region", { name: "Folders" }));
    await expect(rows(page).filter({ hasText: FIRST })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: THIRD })).toHaveCount(1);
  });

  test("goes back when another folder's row takes its place and the finger lifts outside the window", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, SECOND);
    const from = { x: row.right - EDGE_PX, y: row.middle };
    await hand.down(FOREFINGER, from);
    await draw(hand, FOREFINGER, from, {
      x: from.x - row.width * FULL_SWIPE,
      y: row.middle,
    });
    await readFoldersAgain(page, LINKED.toReversed());
    await readFoldersAgain(
      page,
      [THIRD, FIRST, SECOND].flatMap((name) =>
        LINKED.filter((folder) => folder.name === name),
      ),
    );

    await hand.move(FOREFINGER, { x: -EDGE_PX, y: row.middle });
    await hand.up(FOREFINGER);

    await expectNoRowPushedAside(page.getByRole("region", { name: "Folders" }));
    await swipeTowardStart(page, hand, FIRST, share(FULL_SWIPE));
    await expect(rows(page).filter({ hasText: FIRST })).toHaveCount(0);
    await expect(rows(page).filter({ hasText: THIRD })).toHaveCount(1);
  });

  test("stays on a tap with two fingers", async ({ page, browserName }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, FIRST);
    const start = { x: row.left + 60, y: row.middle };

    await hand.down(FOREFINGER, start);
    await hand.down(THUMB, { x: row.right - EDGE_PX, y: row.middle + 3 });
    await hand.move(FOREFINGER, { x: start.x + 1, y: start.y + 1 });
    await hand.up(FOREFINGER);
    await hand.up(THUMB);

    await expectNothingRemovedBefore(page, hand, THIRD);
  });

  test("stays on a short swipe while another finger rests on the next row", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, FIRST);
    const resting = await rowOf(page, SECOND);
    const start = { x: row.left + row.width / 2, y: row.middle };

    await hand.down(FOREFINGER, start);
    await draw(hand, FOREFINGER, start, { x: start.x - 30, y: start.y });
    await hand.down(THUMB, { x: resting.right - EDGE_PX, y: resting.middle });
    await hand.move(FOREFINGER, { x: start.x - 32, y: start.y });
    await hand.up(THUMB);
    await hand.up(FOREFINGER);

    await expectNothingRemovedBefore(page, hand, THIRD);
  });

  test("follows the finger that began the swipe when another one leaves", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, FIRST);
    const resting = await rowOf(page, THIRD);
    const start = { x: row.right - EDGE_PX, y: row.middle };
    const halfway = { x: row.left + row.width / 2, y: row.middle };

    await hand.down(FOREFINGER, start);
    await draw(hand, FOREFINGER, start, halfway);
    await hand.down(THUMB, { x: resting.right - EDGE_PX, y: resting.middle });
    await hand.up(THUMB);
    await draw(hand, FOREFINGER, halfway, { ...halfway, x: row.left + 10 });
    await hand.up(FOREFINGER);

    await expectRemovedAlone(page, FIRST);
  });

  test("opens on Remove when the swipe starts on Rescan, and does not rescan", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const rescan = page.getByRole("button", { name: `Rescan ${SECOND}` });
    const { x, y, width, height } = await boxOf(rescan);
    const from = { x: x + width / 2, y: y + height / 2 };

    await swipe(hand, from, { x: from.x - 100, y: from.y });

    await settle(rows(page).filter({ hasText: SECOND }));
    expect(rescanned).toEqual([]);
    await removeOf(page, SECOND).click();
    await expectRemovedAlone(page, SECOND);
  });

  test("stays on a drag nearly as far up as across", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    const hand = await handOn(page, browserName);
    const row = await rowOf(page, SECOND);
    const from = { x: row.right - EDGE_PX, y: row.middle };

    await swipe(hand, from, { x: from.x - 230, y: from.y - 215 });

    await expect(rows(page)).toHaveCount(LINKED.length);
    await centreRows(page);
    await expectNothingRemovedBefore(page, hand, THIRD);
  });

  test("goes on a full swipe to the right in right-to-left text, and stays on one to the left", async ({
    page,
    browserName,
  }) => {
    await openFolders(page);
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    const hand = await handOn(page, browserName);
    const { left, right, width, middle } = await rowOf(page, SECOND);

    await swipe(
      hand,
      { x: right - EDGE_PX, y: middle },
      { x: right - EDGE_PX - width * FULL_SWIPE, y: middle },
    );
    await swipe(
      hand,
      { x: left + EDGE_PX, y: middle },
      { x: left + EDGE_PX + width * FULL_SWIPE, y: middle },
    );

    await expectRemovedAlone(page, SECOND);
  });

  for (const width of [390, 320]) {
    test.describe(`at the largest text on a screen ${String(width)} px wide`, () => {
      test.use({ viewport: { width, height: 844 } });

      test("opens on a swipe just past Remove, stays open on a nudge and goes on a swipe past the margin", async ({
        page,
        browserName,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await openFolders(page);
        const hand = await handOn(page, browserName);
        const row = await rowOf(page, SECOND);
        const opensBy = (await boxOf(removeOf(page, SECOND).locator("..")))
          .width;
        expect(opensBy).toBeGreaterThan(row.width / 2);
        const swiped = swipedOf(page, SECOND);
        const offset = () =>
          swiped.evaluate((one) => Number.parseFloat(one.style.translate));

        await swipeTowardStart(
          page,
          hand,
          SECOND,
          () => opensBy + JUST_PAST_REMOVE_PX,
        );
        await expect(rows(page)).toHaveCount(LINKED.length);
        const open = await offset();
        await swipe(
          hand,
          { x: row.left + EDGE_PX + NUDGE_PX, y: row.middle },
          { x: row.left + EDGE_PX, y: row.middle },
        );

        await expect(rows(page)).toHaveCount(LINKED.length);
        expect(open).toBeCloseTo(-opensBy, 0);
        expect(await offset()).toBe(open);
        await swipe(
          hand,
          { x: row.left + EDGE_PX + PAST_MARGIN_PX, y: row.middle },
          { x: row.left + EDGE_PX, y: row.middle },
        );
        await expectRemovedAlone(page, SECOND);
      });
    });
  }
});
