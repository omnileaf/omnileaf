import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { expect, settle } from "./fixtures.ts";
import {
  NOT_STARTED,
  pressControl,
  readerBook,
  READER_MORE,
} from "./reader-book.ts";

export const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=";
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
