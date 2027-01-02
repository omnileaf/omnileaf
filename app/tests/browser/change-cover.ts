import type { BrowserContext, Locator, Page } from "@playwright/test";

import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { expect, fakeAppInfo, openFakeApp, settle } from "./fixtures.ts";
import { serveSampleArt } from "./screens.ts";

/** The series of the designs, whose sixth volume's file is gone. */
export const COVER_SERIES = sampleSeriesId(4);

type WireCover = Parameters<FakeBackend["changeSeriesCover"]>[1];

export interface CoverPhone {
  readonly page: Page;
  /** Every cover the library was asked for, in turn. */
  readonly covers: WireCover[];
}

/** Opens the sample library on an Android phone, with its events reaching the page. */
export async function openCoverPhone(
  context: BrowserContext,
  more: (backend: FakeBackend) => Partial<FakeBackend> = () => ({}),
): Promise<CoverPhone> {
  const told: { page?: Page } = {};
  const covers: WireCover[] = [];
  const backend = sampleBackend(
    scenarioFrom(
      new URLSearchParams({ content: "designs", platform: "android" }),
    ),
    {
      emit: (event, payload) => {
        if (told.page !== undefined) {
          void emitFakeEvent(told.page, event, payload).catch(() => undefined);
        }
      },
    },
  );
  const page = await openFakeApp(context, {
    ...backend,
    appInfo: () => fakeAppInfo("android"),
    changeSeriesCover: (series, cover) => {
      covers.push(cover);
      return backend.changeSeriesCover(series, cover);
    },
    ...more(backend),
  });
  told.page = page;
  await serveSampleArt(page);
  return { page, covers };
}

export function coverPage(page: Page, title: string): Locator {
  return page.getByRole("dialog", { name: title });
}

export function coverStage(page: Page): Locator {
  return page.locator("[data-cover-stage]");
}

export function coverFrame(page: Page): Locator {
  return page.locator("[data-cover-frame]");
}

export function zoomSlider(page: Page): Locator {
  return page.getByRole("slider", { name: "Zoom" });
}

export async function openSeriesMenu(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^More/u }).first().tap();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

export async function openCoverSheet(page: Page): Promise<Locator> {
  await page.goto(`/series/${COVER_SERIES}`);
  await (
    await openSeriesMenu(page)
  )
    .getByRole("menuitem", { name: "Change cover…" })
    .tap();
  const sheet = coverPage(page, "Change cover");
  await settle(sheet);
  return sheet;
}

export async function openCoverBooks(page: Page): Promise<Locator> {
  const sheet = await openCoverSheet(page);
  await sheet.getByRole("button", { name: "Choose a page" }).tap();
  const books = coverPage(page, "Choose a book");
  await settle(books);
  return books;
}

export async function openCoverPages(page: Page): Promise<Locator> {
  const books = await openCoverBooks(page);
  await books.getByRole("button", { name: /^Volume 3/u }).tap();
  const pages = coverPage(page, "Choose a page");
  await settle(pages);
  return pages;
}

export async function placePage(page: Page, number: number): Promise<Locator> {
  const pages = await openCoverPages(page);
  await pages
    .getByRole("button", { name: `Page ${String(number)}`, exact: true })
    .tap();
  return placing(page);
}

/** Waits for the picture to be in its frame, which is when its cover can be set. */
export async function placing(page: Page): Promise<Locator> {
  const placer = coverPage(page, "Place the cover");
  await settle(placer);
  await expect(placer.getByRole("button", { name: "Set cover" })).toBeEnabled();
  return placer;
}

export interface PlacedPicture {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where the picture lies behind the frame, in widths of the frame. */
export function placedPicture(page: Page): Promise<PlacedPicture> {
  return coverFrame(page).evaluate((frame) => {
    const picture = frame.querySelector("img");
    if (picture === null) {
      throw new Error("no picture is placed");
    }
    const box = frame.getBoundingClientRect();
    const drawn = picture.getBoundingClientRect();
    return {
      x: (drawn.x - box.x) / box.width,
      y: (drawn.y - box.y) / box.width,
      width: drawn.width / box.width,
      height: drawn.height / box.width,
    };
  });
}
