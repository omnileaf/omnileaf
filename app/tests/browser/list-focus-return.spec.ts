import type { Page } from "@playwright/test";

import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const SERIES = 400;
const FOCUSED_AT = 600;
const READ_ON_TO = 4000;
const SAME_PLACE_PX = 2;

interface Cover {
  readonly href: string;
  readonly top: number;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => sampleSeries(SERIES)),
    librarySeriesCount: () => SERIES,
  },
});

async function scrollTo(page: Page, top: number): Promise<void> {
  await expect
    .poll(async () => {
      const at = await page.getByRole("main").evaluate((screen, goal) => {
        screen.scrollTo({ top: goal });
        return screen.scrollTop;
      }, top);
      await framesPassed(page);
      return Math.abs(at - top);
    })
    .toBeLessThanOrEqual(SAME_PLACE_PX);
}

/** The first cover standing clear of the bars over the screen's two ends. */
function coverInView(page: Page): Promise<Cover | undefined> {
  return page.getByRole("main").evaluate((screen) => {
    const view = screen.getBoundingClientRect();
    return [
      ...screen.querySelectorAll<HTMLAnchorElement>("li a[href^='/series/']"),
    ]
      .map((link) => ({
        href: link.getAttribute("href") ?? "",
        top: link.getBoundingClientRect().top,
      }))
      .find(({ top }) => top > view.top + view.height / 3);
  });
}

async function expectCoverInView(page: Page): Promise<Cover> {
  const cover = await coverInView(page);
  if (cover === undefined) {
    throw new Error("no cover in view");
  }
  return cover;
}

test(
  "comes back to the same place with the focus left on a cover far from it",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("li a[href^='/series/']").first()).toBeVisible();
    await scrollTo(page, FOCUSED_AT);
    const focused = await expectCoverInView(page);
    const link = page.locator(`li a[href='${focused.href}']`).first();
    await link.evaluate((element: HTMLElement) => {
      element.focus({ preventScroll: true });
    });
    await scrollTo(page, READ_ON_TO);
    await expect(link).toBeFocused();
    const opened = await expectCoverInView(page);

    await page
      .locator(`li a[href='${opened.href}']`)
      .first()
      .evaluate((element: HTMLElement) => {
        element.click();
      });
    await expect(page).toHaveURL(opened.href);
    await framesPassed(page);
    await page.goBack();

    await expect
      .poll(() =>
        page
          .locator(`li a[href='${opened.href}']:not([inert] a)`)
          .first()
          .evaluate((element, top) => {
            return Math.abs(element.getBoundingClientRect().top - top);
          }, opened.top),
      )
      .toBeLessThanOrEqual(SAME_PLACE_PX);
  },
);
