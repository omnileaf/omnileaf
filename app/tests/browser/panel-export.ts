import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  framesPassed,
  isUncovered,
  settle,
  viewportOf,
} from "./fixtures.ts";
import {
  NOT_STARTED,
  pressControl,
  readerBook,
  READER_MORE,
} from "./reader-book.ts";

export const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=";
/** A white panel 100 wide and 900 tall. */
export const TALL_PANEL =
  "iVBORw0KGgoAAAANSUhEUgAAAGQAAAOEAQAAAAB/NanmAAAAM0lEQVR42u3HMQ0AAAwDoPo33b7TsMBHesXMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzOzNBtBSiPCXFUn0AAAAAElFTkSuQmCC";
export const TOKEN = "approved-preview";
export const GENERATION = 14;

export function croppingBackend(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    openBook: () => ({ ...readerBook(NOT_STARTED), generation: GENERATION }),
    panelExportCapabilities: () => ({ save: true, share: true }),
    previewPanelExport: () => ({
      kind: "ready",
      token: TOKEN,
      pngBase64: PNG_BASE64,
    }),
  };
}

export function cropDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Save a panel" });
}

export function reviewDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Review crop" });
}

/** Opens More and waits for it to stop moving, since a row that moves between the press and the release loses the click. */
export async function openMore(page: Page, pageNumber = 1): Promise<void> {
  await expect(
    page.getByRole("img", {
      name: `Page ${String(pageNumber)}`,
      exact: true,
    }),
  ).toBeVisible();
  const reveal = page.getByRole("button", {
    name: "Show the controls",
    exact: true,
  });
  if (await reveal.isVisible()) {
    await page.keyboard.press("m");
  }
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  await settle(page.getByRole("dialog").or(page.getByRole("menu")).first());
}

export async function openCrop(page: Page, pageNumber = 1): Promise<Locator> {
  await openMore(page, pageNumber);
  await page.getByText("Save a panel", { exact: true }).click();
  const dialog = cropDialog(page);
  await expect(
    dialog.getByRole("button", { name: "Top left corner" }),
  ).toBeVisible();
  await settle(dialog);
  return dialog;
}

export async function openReview(page: Page): Promise<Locator> {
  const dialog = await openCrop(page);
  await dialog.getByRole("button", { name: "Review crop" }).click();
  const review = reviewDialog(page);
  await expect(
    review.getByRole("img", { name: "Selected panel" }),
  ).toBeVisible();
  return review;
}

/** The button that saves or shares the reviewed crop, which an Android phone's page names in full. */
export function deliveryButton(
  review: Locator,
  delivery: "Save" | "Share",
): Locator {
  return review.getByRole("button", {
    name: new RegExp(`^${delivery}(?: image)?$`, "u"),
  });
}

const LEAST_PICTURE = 160;
const CORNERS = /corner$/u;

/** A crop of a tall panel whose save is refused, which leaves the review open with a message. */
export function refusingBackend(backend: FakeBackend): FakeBackend {
  return {
    ...croppingBackend(backend),
    previewPanelExport: () => ({
      kind: "ready",
      token: TOKEN,
      pngBase64: TALL_PANEL,
    }),
    savePanelExport: () => "placeRefused",
  };
}

/** Names what only a script could have scrolled, as a finger moves nothing that hides what it cuts off. */
function scrolledOutOfReach(dialog: Locator): Promise<string[]> {
  return dialog.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .filter(
        (part) =>
          part.scrollTop > 0 && getComputedStyle(part).overflowY === "hidden",
      )
      .map((part) => part.outerHTML.slice(0, 120)),
  );
}

async function expectReached(part: Locator, foot: number): Promise<void> {
  await framesPassed(part.page());
  await expect(part).toBeInViewport({ ratio: 1 });
  expect(await isUncovered(part)).toBe(true);
  const { y, height } = await boxOf(part);
  expect(y + height).toBeLessThanOrEqual(
    viewportOf(part.page()).height - foot + 1,
  );
}

/** Reaches each button of the dialog by scrolling and by focus, clear of what the system draws at the foot. */
async function expectEveryButtonReached(
  dialog: Locator,
  foot: number,
): Promise<void> {
  const buttons = dialog
    .getByRole("button")
    .and(dialog.page().locator(":enabled"));
  for (const button of await buttons.all()) {
    if (CORNERS.test((await button.getAttribute("aria-label")) ?? "")) {
      continue;
    }
    await button.scrollIntoViewIfNeeded();
    await expectReached(button, foot);
  }
  for (const button of (await buttons.all()).reverse()) {
    if (CORNERS.test((await button.getAttribute("aria-label")) ?? "")) {
      continue;
    }
    await button.focus();
    await expectReached(button, foot);
  }
  expect(await scrolledOutOfReach(dialog)).toEqual([]);
}

/** Walks from the crop to its review and a refused save, and reaches every button and the message on the way. */
export async function expectCropReached(
  page: Page,
  foot: number,
): Promise<void> {
  const crop = await openCrop(page);
  await expectEveryButtonReached(crop, foot);

  await crop.getByRole("button", { name: "Review crop" }).click();
  const review = reviewDialog(page);
  const picture = review.getByRole("img", { name: "Selected panel" });
  await expect(picture).toBeVisible();
  await settle(review);
  expect((await boxOf(picture)).height).toBeGreaterThanOrEqual(LEAST_PICTURE);
  await expectEveryButtonReached(review, foot);

  await deliveryButton(review, "Save").click();
  const message = review.getByRole("status");
  await expect(message).not.toBeEmpty();
  await settle(review);
  await message.scrollIntoViewIfNeeded();
  await expectReached(message, foot);
  expect((await boxOf(picture)).height).toBeGreaterThanOrEqual(LEAST_PICTURE);
  await expectEveryButtonReached(review, foot);
}
