import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const TITLE_TEXT_START = 16;

const TITLED_PAGES = [
  { route: "/settings", title: "Settings" },
  { route: "/browse", title: "Browse" },
  { route: "/history", title: "History" },
  { route: "/creator/Author%20A", title: "Author A" },
] as const;

function titleTextStart(page: Page, title: string): Promise<number> {
  return page
    .getByRole("heading", { level: 1, name: title, exact: true })
    .evaluate(
      (heading) =>
        heading.getBoundingClientRect().left +
        Number.parseFloat(getComputedStyle(heading).paddingInlineStart),
    );
}

test.describe(
  "where a page title starts on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's top app bar");
    });

    for (const { route, title } of TITLED_PAGES) {
      test(`starts the title's text ${String(TITLE_TEXT_START)}px from the screen's start on ${route}`, async ({
        page,
      }) => {
        await page.goto(route);

        await expect
          .poll(() => titleTextStart(page, title))
          .toBe(TITLE_TEXT_START);
      });
    }
  },
);
