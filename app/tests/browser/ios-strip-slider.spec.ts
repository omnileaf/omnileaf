import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  onPlatform,
  setTextScale,
  test,
} from "./fixtures.ts";
import { openLongStrip, tallStripBackend } from "./reader-book.ts";

const SECONDS_A_PAGE = 12;
const EDGE_GAP = 16;
const SCRUBBER_WIDTH = 44;
const NEAR_PX = 1;

test.use({
  backend: tallStripBackend(onPlatform("ios").backend, SECONDS_A_PAGE),
});

test.beforeEach(({ platform }) => {
  test.skip(platform !== "ios", "the iPhone's long strip");
});

function scrubber(page: Page): Locator {
  return page.locator("[data-scrubber]");
}

function handle(page: Page): Locator {
  return page.getByRole("slider", { name: "Page", exact: true });
}

function chapterButtons(page: Page): Locator {
  return page.getByRole("group", { name: "Chapters" });
}

/** The bars keep their own dark theme over a light app, so the colour is asked for inside them. */
function colourInBar(page: Page, token: `--${string}`): Promise<string> {
  return scrubber(page).evaluate((bar, name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    bar.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);
}

async function middleOf(locator: Locator): Promise<number> {
  const box = await boxOf(locator);
  return box.y + box.height / 2;
}

test.describe(
  "an iPhone's page slider in a long strip",
  { tag: "@native" },
  () => {
    test("runs down the right edge between the bars, with the page beside its handle", async ({
      page,
    }) => {
      await openLongStrip(page);

      await expect(scrubber(page)).toBeVisible();
      await expect(page.locator("input[type=range]")).toHaveCount(0);
      const track = await boxOf(scrubber(page));
      expect(track.width).toBe(SCRUBBER_WIDTH);
      expect(track.x + track.width).toBe(
        (page.viewportSize()?.width ?? 0) - EDGE_GAP,
      );
      const count = scrubber(page).locator("[data-scrubber-count]");
      await expect(count).toHaveText("1 / 30");
      expect(
        Math.abs((await middleOf(count)) - (await middleOf(handle(page)))),
      ).toBeLessThanOrEqual(NEAR_PX);
      const more = await boxOf(page.getByRole("button", { name: "More" }));
      expect(track.y).toBeGreaterThan(more.y + more.height);
      const pill = await boxOf(handle(page));
      expect(pill.y).toBeGreaterThan(track.y);
      const buttons = await boxOf(chapterButtons(page));
      expect(track.y + track.height).toBeLessThan(buttons.y);
    });

    test("starts under the title at 200% text", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLongStrip(page);

      const count = await boxOf(
        scrubber(page).locator("[data-scrubber-count]"),
      );
      const title = await boxOf(page.locator("header"));
      expect(count.y).toBeGreaterThan(title.y + title.height);
    });

    test("leaves a small capsule with three buttons below, the time left above it", async ({
      page,
    }) => {
      await openLongStrip(page);

      const group = chapterButtons(page);
      await expect(
        group.getByRole("button", { name: "Start auto scroll" }),
      ).toBeVisible();
      await expect(group.locator("a, button, [aria-disabled]")).toHaveCount(3);
      const capsule = await boxOf(group);
      const time = await boxOf(page.locator("[data-reader-time-left]"));
      expect(time.y + time.height).toBeLessThan(capsule.y);
      const screen = page.viewportSize()?.width ?? 0;
      expect(capsule.width).toBeLessThan(screen / 2);
      expect(
        Math.abs(capsule.x + capsule.width / 2 - screen / 2),
      ).toBeLessThanOrEqual(NEAR_PX);
    });

    test("draws a white pill on a track filled in the accent", async ({
      page,
    }) => {
      await openLongStrip(page);

      await expect(handle(page)).toHaveCSS(
        "background-color",
        await colourInBar(page, "--native-color-switch-thumb"),
      );
      const pill = await boxOf(handle(page));
      expect(pill.height).toBeGreaterThan(pill.width);
      await expect(scrubber(page).locator("[data-scrubber-range]")).toHaveCSS(
        "background-color",
        await colourInBar(page, "--native-color-button-primary"),
      );
    });

    test("scrolls the strip to its end as the handle is dragged down", async ({
      page,
    }) => {
      await openLongStrip(page);
      const track = await boxOf(scrubber(page));
      const x = track.x + track.width / 2;

      await page.mouse.move(x, await middleOf(handle(page)));
      await page.mouse.down();
      await page.mouse.move(x, track.y + track.height, { steps: 6 });
      await expect(scrubber(page).locator("[data-scrubber-count]")).toHaveText(
        "30 / 30",
      );
      await page.mouse.up();

      await expect
        .poll(() =>
          page
            .locator("[data-strip]")
            .evaluate(
              (strip) =>
                strip.scrollHeight - strip.clientHeight - strip.scrollTop,
            ),
        )
        .toBeLessThanOrEqual(2);
      await expect(handle(page)).toHaveAttribute("aria-valuenow", "30");
    });

    test("turns a page with the arrow keys", async ({ page }) => {
      await openLongStrip(page);
      await handle(page).focus();

      await page.keyboard.press("ArrowDown");

      await expect(handle(page)).toHaveAttribute(
        "aria-valuetext",
        "Page 2 of 30",
      );
    });
  },
);
