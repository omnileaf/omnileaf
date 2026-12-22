import type { Page } from "@playwright/test";

import { fakeProtocolRoute } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, openFakeApp, test } from "./fixtures.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  pageIndexOf,
  readerBook,
  READER_MORE,
} from "./reader-book.ts";

const WIDE = { width: 1001, height: 700 };
const PORTRAIT = { width: 500, height: 700 };

async function openSplit(page: Page): Promise<void> {
  await page.getByRole("button", { name: READER_MORE }).click();
  await page.getByText("Split spread", { exact: true }).click();
}

for (const reversed of [false, true]) {
  test(`splits a wide scan in ${reversed ? "RTL" : "LTR"} reading order`, async ({
    context,
  }, info) => {
    const shown: number[] = [];
    const analysed: string[] = [];
    const page = await openFakeApp(context, {
      ...DEFAULT_BACKEND,
      openBook: () => {
        const book = readerBook(NOT_STARTED, 3);
        return {
          ...book,
          readingDirection: reversed ? "rightToLeft" : "leftToRight",
          pages: book.pages.map((entry, index) => ({
            ...entry,
            size: index === 1 ? PORTRAIT : WIDE,
          })),
        };
      },
      pagePanels: ({ path }) => {
        analysed.push(path);
        return null;
      },
      pageShown: (_, index) => {
        shown.push(index);
        return null;
      },
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route(fakeProtocolRoute("omni"), async (route) => {
      const size = pageIndexOf(route.request().url()) === 1 ? PORTRAIT : WIDE;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size.width)}" height="${String(size.height)}"><rect width="100%" height="100%" fill="blue"/></svg>`,
      });
    });
    await page.goto(`/read/${BOOK_ID}`);
    const first = page.getByRole("img", { name: "Page 1", exact: true });
    await expect(first).toBeVisible();
    const source = await first.getAttribute("src");
    const before = [...shown];
    await openSplit(page);

    const bar = page.getByRole("group", { name: "Split spread" });
    const status = bar.getByRole("status");
    const forward = reversed ? "ArrowLeft" : "ArrowRight";
    const back = reversed ? "ArrowRight" : "ArrowLeft";
    async function expectHalf(index: number, right: boolean): Promise<void> {
      await expect(status).toHaveText(`Half ${String(index)} of 2`);
      await expect(first).toHaveAttribute("src", source ?? "");
      const geometry = await first.evaluate((image) => {
        const frame = image.parentElement?.getBoundingClientRect();
        const bounds = image.getBoundingClientRect();
        return {
          offset: Math.round(
            (((frame?.left ?? 0) - bounds.left) * 1001) / bounds.width,
          ),
          width: Math.round(((frame?.width ?? 0) * 1001) / bounds.width),
        };
      });
      expect(geometry).toEqual(
        right ? { offset: 500, width: 501 } : { offset: 0, width: 500 },
      );
    }
    await expectHalf(1, reversed);
    const nextHalf = bar.getByRole("button", { name: "Next half" });
    if (info.project.use.hasTouch === true) await nextHalf.tap();
    else await page.keyboard.press(forward);
    await expectHalf(2, !reversed);
    await expect(
      bar.getByRole("button", { name: "Previous half" }),
    ).toBeVisible();
    expect(shown).toEqual(before);
    await page.keyboard.press("Control+=");
    await expect(first).toHaveCSS("position", "relative");
    await page.keyboard.press("Control+0");
    await expectHalf(2, !reversed);

    await page.keyboard.press(forward);
    await expect(status).toHaveText("No split spread on this page");
    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toHaveCSS("position", "relative");
    await page.keyboard.press(back);
    await expectHalf(2, !reversed);
    await page.keyboard.press(forward);
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 1 of 2");
    await page.keyboard.press(forward);
    await expect(status).toHaveText("Half 2 of 2");
    await page.keyboard.press(forward);
    await expect(
      page.getByRole("heading", { name: /finished/u }),
    ).toBeVisible();
    await page.keyboard.press(back);
    await expect(status).toHaveText("Half 2 of 2");
    await bar.getByRole("button", { name: "Full page" }).click();
    await expect(bar).toHaveCount(0);
    await expect(
      page.getByRole("img", { name: "Page 3", exact: true }),
    ).toHaveCSS("position", "relative");
    expect(analysed).toEqual([]);
  });
}

test("keeps paired pages whole and can turn past unreadable artwork", async ({
  context,
}) => {
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: () => {
      const book = readerBook({ ...NOT_STARTED, startPage: 1 }, 4);
      return {
        ...book,
        readingDirection: "leftToRight",
        pages: book.pages.map((entry, index) => ({
          ...entry,
          size: index === 3 ? WIDE : PORTRAIT,
        })),
      };
    },
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ layout: "two" }),
    );
  });
  await page.route(fakeProtocolRoute("omni"), async (route) => {
    if (pageIndexOf(route.request().url()) === 3) {
      await route.fulfill({ status: 404 });
      return;
    }
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="700"><rect width="100%" height="100%" fill="blue"/></svg>',
    });
  });
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 2", exact: true }),
  ).toBeVisible();
  await openSplit(page);
  const bar = page.getByRole("group", { name: "Split spread" });
  for (const number of [2, 3]) {
    await expect(
      page.getByRole("img", { name: `Page ${String(number)}`, exact: true }),
    ).toHaveCSS("position", "relative");
  }
  await expect(bar.getByRole("status")).toHaveText(
    "No split spread on this page",
  );
  await bar.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("button", { name: /Try again/u })).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText(
    "No split spread on this page",
  );
  await bar.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("heading", { name: /finished/u })).toBeVisible();
});

test("follows split spreads into the next book and back", async ({
  context,
}) => {
  let generation = 0;
  const page = await openFakeApp(context, {
    ...DEFAULT_BACKEND,
    openBook: (id) => {
      const book = readerBook(NOT_STARTED, 1);
      const next = id === NEXT_BOOK.id;
      return {
        ...book,
        id,
        generation: ++generation,
        readingDirection: "leftToRight",
        previous: next
          ? {
              ...NEXT_BOOK,
              id: BOOK_ID,
              title: book.title,
              pageCount: 1,
            }
          : null,
        next: next ? null : NEXT_BOOK,
        pages: book.pages.map((entry) => ({ ...entry, size: WIDE })),
      };
    },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(fakeProtocolRoute("omni"), (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1001" height="700"><rect width="100%" height="100%" fill="blue"/></svg>',
    }),
  );
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("img", { name: "Page 1", exact: true }),
  ).toBeVisible();
  await openSplit(page);
  const status = page
    .getByRole("group", { name: "Split spread" })
    .getByRole("status");

  await expect(status).toHaveText("Half 1 of 2");
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("Half 2 of 2");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("link", { name: /^Read /u }).click();
  await expect(page).toHaveURL(new RegExp(NEXT_BOOK.id));
  await expect(status).toHaveText("Half 1 of 2");
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(new RegExp(BOOK_ID));
  await expect(status).toHaveText("Half 2 of 2");
});
