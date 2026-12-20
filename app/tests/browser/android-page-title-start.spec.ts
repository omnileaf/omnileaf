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

const LABELLED_PAGES = TITLED_PAGES.filter(
  ({ route }) => route === "/browse" || route === "/history",
);

async function screenshotModeLabel(page: Page, route: string) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({ activity: { kind: "on" } }),
    );
  });
  await page.goto(route);
  const label = page
    .locator("main")
    .getByText("Screenshot mode", { exact: true });
  await expect(label).toBeVisible();
  return label;
}

function heightAndRadius(
  label: Awaited<ReturnType<typeof screenshotModeLabel>>,
) {
  return label.evaluate((pill) => {
    const height = pill.getBoundingClientRect().height;
    return [
      height,
      Math.min(
        Number.parseFloat(getComputedStyle(pill).borderStartStartRadius),
        height / 2,
      ),
    ];
  });
}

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

    for (const { route, title } of LABELLED_PAGES) {
      test(`starts the Screenshot mode label where the title's text starts on ${route}`, async ({
        page,
      }) => {
        await page.addInitScript(() => {
          localStorage.setItem(
            "omnileaf.screenshotMode",
            JSON.stringify({ activity: { kind: "on" } }),
          );
        });
        await page.goto(route);
        const label = page
          .locator("main")
          .getByText("Screenshot mode", { exact: true });
        await expect(label).toBeVisible();

        const labelStart = await label.evaluate(
          (pill) => pill.getBoundingClientRect().left,
        );

        expect(labelStart).toBe(await titleTextStart(page, title));
        expect(labelStart).toBe(TITLE_TEXT_START);
      });
    }

    test("draws the Screenshot mode label 20px tall and fully round", async ({
      page,
    }) => {
      const label = await screenshotModeLabel(page, "/history");

      expect(await heightAndRadius(label)).toEqual([20, 10]);
    });
  },
);

test.describe(
  "the Screenshot mode label on an iPhone",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("ios") });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "the iPhone's look");
    });

    test("keeps the iPhone's label 24px tall and fully round", async ({
      page,
    }) => {
      const label = await screenshotModeLabel(page, "/history");

      expect(await heightAndRadius(label)).toEqual([24, 12]);
    });
  },
);
