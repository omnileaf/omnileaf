import type { Locator, Page } from "@playwright/test";

import type { LibraryTag } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
  tokenColour,
} from "./fixtures.ts";

const FIRST_TAGS: readonly LibraryTag[] = [
  { name: "Slice of life", seriesCount: 12 },
  { name: "Seinen", seriesCount: 7 },
];
const SHORT_SWIPE = 0.25;
const FULL_SWIPE = 0.75;
const TOUCH_TARGET = 44;
const NUDGE = 0.08;
const JUST_PAST_ACTIONS_PX = 10;
const PAST_ACTIONS_AND_MARGIN_PX = 50;

let tags: LibraryTag[] = [...FIRST_TAGS];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryTags: () => tags,
    removeLibraryTag: (tag) => {
      tags = tags.filter((one) => one.name !== tag);
      return [];
    },
    labelSeries: (_series, changes) => {
      tags = FIRST_TAGS.filter(
        (tag) =>
          changes.tagsAdded.includes(tag.name) ||
          tags.some((one) => one.name === tag.name),
      );
      return null;
    },
  },
});

test.beforeEach(() => {
  tags = [...FIRST_TAGS];
});

function rowOf(page: Page, tag: string): Locator {
  return page
    .getByRole("list", { name: "Tags" })
    .getByRole("listitem")
    .filter({ hasText: tag });
}

function swipedOf(page: Page, tag: string): Locator {
  return rowOf(page, tag).locator("[data-swiped]");
}

async function swipeTowardStart(target: Locator, share: number): Promise<void> {
  const box = await boxOf(target);
  await swipeTowardStartBy(target, box.width * share);
}

async function actionsWidthOf(swiped: Locator): Promise<number> {
  return swiped.evaluate(
    (row) =>
      row.nextElementSibling?.getBoundingClientRect().width ?? Number.NaN,
  );
}

async function swipeTowardStartBy(target: Locator, px: number): Promise<void> {
  const box = await boxOf(target);
  const across = -px;
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: start.x + moved,
    clientY: start.y,
  });
  await target.dispatchEvent("pointerdown", at(0));
  for (const moved of [across / 4, across / 2, across]) {
    await target.dispatchEvent("pointermove", at(moved));
  }
  await target.dispatchEvent("pointerup", at(across));
}

async function tap(target: Locator): Promise<void> {
  const touch = { pointerType: "touch", pointerId: 9, isPrimary: true };
  await target.dispatchEvent("pointerdown", touch);
  await target.dispatchEvent("pointerup", touch);
  await target.dispatchEvent("click");
}

async function isUncovered(control: Locator): Promise<boolean> {
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return top !== null && element.contains(top);
  });
}

async function expectOpenAtItsActions(swiped: Locator): Promise<void> {
  const gap = await swiped.evaluate((row) => {
    const shift = Number.parseFloat(getComputedStyle(row).translate);
    const strip = row.nextElementSibling?.getBoundingClientRect().width;
    return shift + (strip ?? Number.NaN);
  });
  expect(gap).toBeCloseTo(0);
}

test.describe("Manage tags on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "ios", "iOS's swipe actions");
    await page.goto("/settings/library/tags");
    await expect(rowOf(page, "Seinen")).toBeVisible();
  });

  test("sets each tag's count at the end of its row", async ({ page }) => {
    const row = await boxOf(rowOf(page, "Seinen"));
    const count = await boxOf(rowOf(page, "Seinen").getByText("7 series"));

    expect(count.x + count.width).toBeGreaterThan(row.x + row.width - 32);
  });

  test("finds a tag in a grey capsule without a border", async ({ page }) => {
    const field = page
      .locator("[data-slot=input-group]")
      .filter({ has: page.getByRole("searchbox", { name: "Find a tag" }) });
    const box = await boxOf(field);

    await expect(field).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-secondary"),
    );
    await expect(field).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
    expect(box.height).toBe(TOUCH_TARGET);
    expect(
      await field.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
      ),
    ).toBeGreaterThanOrEqual(TOUCH_TARGET / 2);
  });

  test("shows Rename in green and Delete in red from a swipe toward the start", async ({
    page,
  }) => {
    const rename = rowOf(page, "Seinen").getByRole("button", {
      name: "Rename Seinen",
    });
    const remove = rowOf(page, "Seinen").getByRole("button", {
      name: "Delete Seinen",
    });

    await swipeTowardStart(swipedOf(page, "Seinen"), SHORT_SWIPE);

    await settle(rowOf(page, "Seinen"));
    await expectOpenAtItsActions(swipedOf(page, "Seinen"));
    expect(await isUncovered(rename)).toBe(true);
    expect(await isUncovered(remove)).toBe(true);
    await expect(rename).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-button-primary"),
    );
    await expect(remove).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-swipe-destructive"),
    );
  });

  test("deletes a tag from its swipe action and offers Undo", async ({
    page,
  }) => {
    const remove = rowOf(page, "Seinen").getByRole("button", {
      name: "Delete Seinen",
    });

    await swipeTowardStart(swipedOf(page, "Seinen"), SHORT_SWIPE);
    await settle(rowOf(page, "Seinen"));
    await expectOpenAtItsActions(swipedOf(page, "Seinen"));
    expect(await isUncovered(remove)).toBe(true);
    await tap(remove);

    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  });

  test("deletes a tag from a full swipe toward the start and brings it back on Undo", async ({
    page,
  }) => {
    await swipeTowardStart(swipedOf(page, "Seinen"), FULL_SWIPE);

    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toBeVisible();
    await settle(undo);
    await undo.click();

    await expect(rowOf(page, "Seinen")).toBeVisible();
  });

  test("keeps an open row open on a nudge toward the start and deletes on a swipe past its actions", async ({
    page,
  }) => {
    await swipeTowardStart(swipedOf(page, "Seinen"), SHORT_SWIPE);
    await settle(rowOf(page, "Seinen"));

    await swipeTowardStart(swipedOf(page, "Seinen"), NUDGE);
    await settle(rowOf(page, "Seinen"));
    await expectOpenAtItsActions(swipedOf(page, "Seinen"));

    await swipeTowardStart(swipedOf(page, "Seinen"), SHORT_SWIPE);
    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  });

  test("only opens a closed row swiped just past its actions", async ({
    page,
  }) => {
    const actionsPx = await actionsWidthOf(swipedOf(page, "Seinen"));

    await swipeTowardStartBy(
      swipedOf(page, "Seinen"),
      actionsPx + JUST_PAST_ACTIONS_PX,
    );

    await settle(rowOf(page, "Seinen"));
    await expectOpenAtItsActions(swipedOf(page, "Seinen"));
  });

  test("deletes a closed row swiped past its actions and a margin", async ({
    page,
  }) => {
    const actionsPx = await actionsWidthOf(swipedOf(page, "Seinen"));

    await swipeTowardStartBy(
      swipedOf(page, "Seinen"),
      actionsPx + PAST_ACTIONS_AND_MARGIN_PX,
    );

    await expect(rowOf(page, "Seinen")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  });
});
