import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  holdControls,
  NOT_STARTED,
  READER_MORE,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const SETTINGS_KEY = "omnileaf.readerSettings.all";
const SHADE_PX = 136;
const HOME_BAR_PX = 34;
const NO_BLUR = "none";
const CLEAR_AT_THE_TOP = /^linear-gradient\(rgba\(0, 0, 0, 0\)/;
const GONE = { opacity: "0", visibility: "hidden", blur: NO_BLUR };
const LOOKS = [
  { theme: "dark", controls: "dark" },
  { theme: "light", controls: "matchApp" },
] as const;
const STRIP_PAGE = { width: 800, height: 2400 };
const BOOK = readerBook(NOT_STARTED);
const FORMS = [
  { name: "a paged book", book: BOOK },
  {
    name: "a long strip",
    book: {
      ...BOOK,
      pages: BOOK.pages.map((page) => ({ ...page, size: STRIP_PAGE })),
    },
  },
] as const;

function backendWith(book: typeof BOOK): FakeBackend {
  return { ...readerBackend(DEFAULT_BACKEND), openBook: () => book };
}

function shadeOf(page: Page): Locator {
  return page.locator("main > [data-reader-bar-shade]");
}

function lowerBar(page: Page): Locator {
  return page.locator("main > div:has(input[type=range])");
}

async function open(
  page: Page,
  controls: (typeof LOOKS)[number]["controls"] = "dark",
): Promise<void> {
  await page.addInitScript(
    ({ key, look, series }) => {
      localStorage.setItem(key, look);
      localStorage.setItem(`omnileaf.stripFound.${series}`, "seen");
      localStorage.setItem("omnileaf.readerGuide.strip", "seen");
    },
    {
      key: SETTINGS_KEY,
      look: JSON.stringify({ controls }),
      series: BOOK_SERIES_ID,
    },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await holdControls(page.getByRole("button", { name: READER_MORE }));
  await expect(lowerBar(page)).toHaveCSS("opacity", "1");
  await settle(lowerBar(page));
}

async function hideTheControls(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Hide the controls", exact: true })
    .dispatchEvent("click", { detail: 1 });
}

function drawnBy(shade: Locator): Promise<typeof GONE> {
  return shade.evaluate((element) => {
    const { opacity, visibility, backdropFilter } = getComputedStyle(element);
    return { opacity, visibility, blur: backdropFilter };
  });
}

test.describe("the shade under an iPhone's reader", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");
  test.use({
    platform: "ios",
    viewport: { width: 390, height: 844 },
    backend: backendWith(BOOK),
  });

  for (const { name, book } of FORMS) {
    test.describe(`in ${name}`, () => {
      test.use({ backend: backendWith(book) });

      for (const { theme, controls } of LOOKS) {
        test.describe(`with ${theme} bars`, () => {
          test.use({ colorScheme: theme });

          test("fades the page out from the bottom of the screen, in the bars' own fill", async ({
            page,
          }) => {
            await open(page, controls);
            const shade = shadeOf(page);
            await page.evaluate((inset) => {
              document.documentElement.style.setProperty(
                "--system-inset-bottom",
                `${String(inset)}px`,
              );
            }, HOME_BAR_PX);

            const box = await boxOf(shade);
            const screen = viewportOf(page);
            const { image, mask } = await shade.evaluate((element) => {
              const style = getComputedStyle(element);
              return { image: style.backgroundImage, mask: style.maskImage };
            });

            expect(box).toEqual({
              x: 0,
              y: screen.height - SHADE_PX - HOME_BAR_PX,
              width: screen.width,
              height: SHADE_PX + HOME_BAR_PX,
            });
            const fill = await tokenColour(
              page,
              "--native-color-reader-bar-fill",
              theme,
            );
            expect(image).toBe(
              `linear-gradient(to top, ${fill}, rgba(0, 0, 0, 0))`,
            );
            expect(mask).toMatch(CLEAR_AT_THE_TOP);
            expect((await drawnBy(shade)).blur).not.toBe(NO_BLUR);
          });
        });
      }

      test("lies under the bars and lets every touch through", async ({
        page,
      }) => {
        await open(page);

        const shade = await boxOf(shadeOf(page));
        const pages = await boxOf(page.getByRole("group", { name: "Pages" }));
        const hits = await page.evaluate(
          ([side, middle, row, edge]) =>
            [
              document.elementsFromPoint(side, edge),
              document.elementsFromPoint(middle, row),
            ].map((found) => ({
              shade: found.some((one) =>
                one.hasAttribute("data-reader-bar-shade"),
              ),
              pages: found.some(
                (one) => one.getAttribute("aria-label") === "Pages",
              ),
            })),
          [
            2,
            pages.x + pages.width / 2,
            pages.y + pages.height / 2,
            shade.y + shade.height - 2,
          ] as const,
        );
        const isUnderTheBars = await shadeOf(page).evaluate((element) => {
          const bars = document.querySelector(
            "main > div:has(input[type=range])",
          );
          return (
            bars !== null &&
            (element.compareDocumentPosition(bars) &
              Node.DOCUMENT_POSITION_FOLLOWING) !==
              0 &&
            getComputedStyle(element).zIndex === "auto"
          );
        });

        expect(hits).toEqual([
          { shade: false, pages: false },
          { shade: false, pages: true },
        ]);
        expect(isUnderTheBars).toBe(true);
      });

      test("fades with the bars and leaves no blur behind once they are hidden", async ({
        page,
      }) => {
        await open(page);
        const shade = shadeOf(page);

        await hideTheControls(page);
        await expect(lowerBar(page)).toHaveCSS("opacity", "0");
        await expect.poll(() => drawnBy(shade)).toEqual(GONE);
        await page
          .getByRole("button", { name: "Show the controls", exact: true })
          .dispatchEvent("click", { detail: 1 });
        await expect(shade).toHaveCSS("opacity", "1");
        await expect(shade).toHaveCSS("visibility", "visible");
        expect((await drawnBy(shade)).blur).not.toBe(NO_BLUR);
      });
    });
  }

  test("keeps its blur for as long as it takes to fade, which is as long as the bars take", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);

    const fading = shadeOf(page).evaluate(async (shade) => {
      const bars = document.querySelector("main > div:has(input[type=range])");
      const lengthsOf = (element: Element | null): unknown[] =>
        (element?.getAnimations() ?? [])
          .filter(
            (one) =>
              one instanceof CSSTransition &&
              one.transitionProperty === "opacity",
          )
          .map((one) => one.effect?.getComputedTiming().duration);
      await new Promise<void>((hidden) => {
        new MutationObserver((_, observer) => {
          observer.disconnect();
          hidden();
        }).observe(shade, { attributeFilter: ["data-reader-bar-shade"] });
      });
      const lengths = { shade: lengthsOf(shade), bars: lengthsOf(bars) };
      for (const one of shade.getAnimations()) {
        one.pause();
        one.currentTime = Number(lengths.shade[0]) / 2;
      }
      const { opacity, visibility, backdropFilter } = getComputedStyle(shade);
      return { lengths, opacity: Number(opacity), visibility, backdropFilter };
    });
    await hideTheControls(page);
    const fade = await fading;

    expect(fade.lengths.shade).toHaveLength(1);
    expect(fade.lengths.shade).toEqual(fade.lengths.bars);
    expect(fade.opacity).toBeGreaterThan(0);
    expect(fade.opacity).toBeLessThan(1);
    expect(fade.visibility).toBe("visible");
    expect(fade.backdropFilter).not.toBe(NO_BLUR);
  });

  test("goes at once with the bars under Reduce Motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);

    await hideTheControls(page);
    await expect(lowerBar(page)).toHaveCSS("opacity", "0");

    expect(await drawnBy(shadeOf(page))).toEqual(GONE);
  });

  test("drops its blur under Reduce Transparency", async ({ page }) => {
    await open(page);

    await page.evaluate(() => {
      document.documentElement.dataset.transparency = "reduced";
    });

    expect(await drawnBy(shadeOf(page))).toEqual({
      opacity: "1",
      visibility: "visible",
      blur: NO_BLUR,
    });
  });
});

for (const { name, platform, viewport } of [
  {
    name: "an Android phone",
    platform: "android",
    viewport: { width: 390, height: 844 },
  },
  { name: "an iPad", platform: "ios", viewport: { width: 820, height: 1180 } },
] as const) {
  test.describe(`the reader's lower bar on ${name}`, () => {
    test.use({ platform, viewport, backend: backendWith(BOOK) });

    test("casts no shade", async ({ page }) => {
      await open(page);

      await expect(shadeOf(page)).toHaveCount(0);
    });
  });
}
