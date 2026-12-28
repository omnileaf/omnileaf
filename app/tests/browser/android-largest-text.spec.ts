import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  pressControl,
  READER_MORE,
  readerBackend,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import { sampleLibraryOn, type Screen, SCREENS, visit } from "./screens.ts";
import { devToolsFinger } from "./touch-finger.ts";

const SMALL_PHONE = { width: 320, height: 640 };
const FINGER_STEPS = 8;
const PULL_PX = 260;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen is called ${name}`);
  }
  return found;
}

async function pullFrom(target: Locator, by: number): Promise<void> {
  const { x, y, width, height } = await boxOf(target);
  const finger = await devToolsFinger(
    target.page(),
    { x: x + width / 2, y: y + height / 2 },
    { steps: FINGER_STEPS },
  );
  await finger.to(0, by);
  await finger.release();
}

test.describe(
  "the reader's More sheet on a small Android phone",
  { tag: "@native" },
  () => {
    test.use({
      viewport: SMALL_PHONE,
      backend: readerBackend(DEFAULT_BACKEND),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's phone sheet");
    });

    async function openMore(page: Page): Promise<Locator> {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await waitForTheBook(page);
      await pressControl(page.getByRole("button", { name: READER_MORE }));
      const sheet = page.getByRole("dialog");
      await settle(sheet);
      return sheet;
    }

    test("scrolls under a finger to its last action at the largest text", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      const sheet = await openMore(page);
      const last = sheet.getByRole("menuitem", { name: "Back to the library" });
      await expect(last).not.toBeInViewport({ ratio: 1 });

      await pullFrom(sheet.getByRole("menuitem").nth(2), -PULL_PX);

      await expect(last).toBeInViewport({ ratio: 1 });
      await last.tap();
      await expect(page).toHaveURL("/");
    });

    test("still closes when its actions fit and are pulled down", async ({
      page,
    }) => {
      const sheet = await openMore(page);

      await pullFrom(sheet.getByRole("menuitem").first(), PULL_PX);

      await expect(sheet).toHaveCount(0);
    });
  },
);

const FITTING_SCREENS = [
  "series with its More menu open",
  "history with an entry's menu open",
  "series with a long title",
  "crash report prompt",
  "a file Omnileaf can't open",
] as const;

test.describe(
  "at the largest text on a small Android phone",
  { tag: "@native" },
  () => {
    test.use({ viewport: SMALL_PHONE });

    test.beforeEach(async ({ platform, page }) => {
      test.skip(platform !== "android", "Android's phone look");
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    for (const name of FITTING_SCREENS) {
      const screen = screenNamed(name);

      test.describe(name, () => {
        test.use({ backend: screen.backend("android") });

        test("stays within the window's width", async ({ page }) => {
          await visit(page, screen, "android");

          expect(await sidewaysOverflow(page, "body")).toEqual([]);
        });
      });
    }

    test.describe("the crash report prompt", () => {
      const prompt = screenNamed("crash report prompt");
      test.use({ backend: prompt.backend("android") });

      test("keeps each word of its title that a line can hold whole", async ({
        page,
      }) => {
        await visit(page, prompt, "android");

        expect(
          await page.locator("[data-prompt-title]").evaluate((title) => {
            const words = title.textContent.trim().split(" ");
            title.replaceChildren(
              ...words.flatMap((word) => {
                const span = document.createElement("span");
                span.textContent = word;
                return [span, " "];
              }),
            );
            const line = title.parentElement?.clientWidth ?? 0;
            return [...title.querySelectorAll("span")]
              .filter((word) => word.getClientRects().length > 1)
              .filter((word) => {
                word.style.whiteSpace = "nowrap";
                return word.offsetWidth <= line;
              })
              .map((word) => word.textContent);
          }),
        ).toEqual([]);
      });
    });

    test.describe("a choice dialog", () => {
      test.use({ backend: sampleLibraryOn("android") });

      test("keeps every option's words within its row", async ({ page }) => {
        await page.goto("/settings/library/tabs");
        await page
          .getByRole("button", { name: /^The library opens on/ })
          .click();
        const dialog = page.getByRole("dialog", {
          name: "The library opens on",
        });
        await settle(dialog);

        expect(
          await dialog
            .getByRole("radio")
            .evaluateAll((radios) =>
              radios
                .filter((radio) => radio.scrollHeight > radio.clientHeight)
                .map((radio) => radio.textContent.trim()),
            ),
        ).toEqual([]);
      });
    });
  },
);
