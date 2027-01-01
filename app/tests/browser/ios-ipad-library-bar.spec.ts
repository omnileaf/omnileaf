import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { sidewaysOverflow } from "./sideways-overflow.ts";

const SIZES = [
  ["upright", { width: 834, height: 1194 }],
  ["on its side", { width: 1180, height: 820 }],
] as const;
const SCROLLED_PX = 500;
const PAST_THE_NAME_PX = 180;
const STEP_PX = 9;
const PROBES_ACROSS = 24;
const PROBE_STEP_PX = 3;
const STILL_PX = 0.6;

testOnlyInItsWebview("ios");
test.use({
  backend: sampleLibraryOn("ios", { content: "designs-128-series" }),
});
test.beforeEach(({ page }, { project }) => {
  const width = project.use.viewport?.width ?? viewportOf(page).width;
  test.skip(width < MEDIUM_MIN_WIDTH, "iPads only");
});

function mainBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Main" });
}

function titleBar(page: Page): Locator {
  return page.locator("[data-title-bar]");
}

function categories(page: Page): Locator {
  return page.getByRole("tablist", { name: "Categories" });
}

function foldedName(page: Page): Locator {
  return titleBar(page).getByText("Library", { exact: true });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Series" }).getByRole("listitem");
}

async function framesDrawn(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await Promise.all(document.getAnimations().map((a) => a.finished));
  });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(covers(page).first()).toBeVisible();
  await expect(categories(page)).toBeVisible();
  await framesDrawn(page);
}

/** Keeps the covers' places without drawing them, since a browser with no graphics card takes half a second to draw them again at every step. */
async function leaveCoversUndrawn(page: Page): Promise<void> {
  await page.addStyleTag({
    content: "[aria-label='Series'] { visibility: hidden; }",
  });
}

async function scrollLibraryTo(page: Page, top: number): Promise<void> {
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTo({ top: to });
  }, top);
  await framesDrawn(page);
  await expect(foldedName(page)).toHaveCSS("opacity", "1");
}

/** Names what a cover shows through at points over the pinned bar, from the window's top to under the categories. */
async function coversSeenInBar(page: Page): Promise<string[]> {
  return page.evaluate(
    ([across, down]) => {
      const head = document.querySelector("[data-library-head]");
      if (head === null) {
        throw new Error("the Library has no head");
      }
      const { bottom } = head.getBoundingClientRect();
      const seen: string[] = [];
      for (let y = 1; y < bottom; y += down) {
        for (let at = 0.5; at < across; at += 1) {
          const x = (at / across) * document.documentElement.clientWidth;
          const top = document.elementFromPoint(x, y);
          if (
            top?.closest(
              "[data-title-bar], [data-library-head], [data-app-navigation]",
            ) == null
          ) {
            seen.push(`${String(Math.round(x))},${String(y)}`);
          }
        }
      }
      return seen;
    },
    [PROBES_ACROSS, PROBE_STEP_PX] as const,
  );
}

for (const [held, viewport] of SIZES) {
  test.describe(`the Library scrolled on an iPad held ${held}`, () => {
    test.use({ viewport });

    test("keeps its name and categories, with the covers going under both", async ({
      page,
    }) => {
      await openLibrary(page);

      await scrollLibraryTo(page, SCROLLED_PX);

      const [tabs, name, row, bar] = await Promise.all([
        boxOf(mainBar(page)),
        boxOf(foldedName(page)),
        boxOf(categories(page)),
        boxOf(titleBar(page)),
      ]);
      expect(name.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
      expect(row.y).toBeGreaterThanOrEqual(name.y + name.height);
      expect(row.y - (bar.y + bar.height)).toBeLessThan(row.height);
      const ground = await tokenColour(page, "--color-background");
      await expect(titleBar(page)).toHaveCSS("background-color", ground);
      await expect(page.locator("[data-library-head]")).toHaveCSS(
        "background-color",
        ground,
      );
      expect(await coversSeenInBar(page)).toEqual([]);
    });

    test("still changes the category from the scrolled bar", async ({
      page,
    }) => {
      await openLibrary(page);
      await scrollLibraryTo(page, SCROLLED_PX);
      const second = categories(page).getByRole("tab").nth(1);

      await second.click();

      await expect(second).toHaveAttribute("aria-selected", "true");
    });

    test("brings a cover reached with the arrow keys out from under the bar", async ({
      page,
    }) => {
      await openLibrary(page);
      await covers(page).first().getByRole("link").first().focus();
      for (let row = 0; row < 3; row += 1) {
        await page.keyboard.press("ArrowDown");
      }
      const focused = page.locator("main :focus");
      for (let row = 0; row < 2; row += 1) {
        await scrollLibraryTo(
          page,
          (await focused.evaluate((element) => {
            const main = element.closest("main");
            return (main?.scrollTop ?? 0) + element.getBoundingClientRect().top;
          })) - 200,
        );
        await page.keyboard.press("ArrowUp");
        const head = await boxOf(page.locator("[data-library-head]"));

        expect((await boxOf(focused)).y).toBeGreaterThanOrEqual(
          head.y + head.height - STILL_PX,
        );
      }
    });

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`moves nothing as the bar changes, with motion ${reducedMotion === "reduce" ? "reduced" : "on"}`, async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion });
        await openLibrary(page);
        await leaveCoversUndrawn(page);

        const frames = await page.getByRole("main").evaluate(
          async (main, [step, last]) => {
            const list = main.querySelector("[aria-label=Series]");
            const head = main.querySelector("[data-library-head]");
            const bar = main.querySelector("[data-title-bar]");
            if (list === null || head === null || bar === null) {
              throw new Error("the Library is not drawn");
            }
            const taken = [];
            const tops = [];
            for (let top = 0; top <= last; top += step) {
              tops.push(top);
            }
            for (const top of [...tops, ...tops.toReversed()]) {
              main.scrollTop = top;
              await new Promise(requestAnimationFrame);
              taken.push({
                list: list.getBoundingClientRect().top + main.scrollTop,
                bar: bar.getBoundingClientRect().height,
                head: head.getBoundingClientRect().height,
                gap:
                  head.getBoundingClientRect().top -
                  bar.getBoundingClientRect().bottom,
              });
            }
            return taken;
          },
          [STEP_PX, PAST_THE_NAME_PX] as const,
        );

        const [first] = frames;
        for (const frame of frames) {
          expect(Math.abs(frame.list - (first?.list ?? 0))).toBeLessThan(
            STILL_PX,
          );
          expect(frame.bar).toBe(first?.bar);
          expect(frame.head).toBe(first?.head);
          expect(frame.gap).toBeGreaterThan(-1);
        }
        expect(frames.some(({ gap }) => gap <= 0)).toBe(true);
      });
    }

    test("fits the largest text into the scrolled bar", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openLibrary(page);
      await scrollLibraryTo(page, SCROLLED_PX);

      const [tabs, name, row] = await Promise.all([
        boxOf(mainBar(page)),
        boxOf(foldedName(page)),
        boxOf(categories(page)),
      ]);

      expect(name.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
      expect(row.y).toBeGreaterThanOrEqual(name.y + name.height);
      expect(await coversSeenInBar(page)).toEqual([]);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}
