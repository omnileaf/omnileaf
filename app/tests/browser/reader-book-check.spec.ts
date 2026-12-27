import { expect, test } from "./fixtures.ts";
import { BOOK_TITLE, waitForTheBook } from "./reader-book.ts";

const FRAMES_ON_THE_PAGE_LEFT = 20;

test("waits for the reader while the page being left has a More button of its own", async ({
  page,
}) => {
  const more = `<button aria-label="More for ${BOOK_TITLE}"></button>`;
  await page.setContent(`
    <html lang="en">
      <head><title>Leaving a page</title></head>
      <body><main>${more}</main></body>
    </html>
  `);
  await page.evaluate(
    ([frames, button]) => {
      let framesLeft: number = frames;
      const frame = (): void => {
        framesLeft -= 1;
        if (framesLeft > 0) {
          requestAnimationFrame(frame);
          return;
        }
        const main = document.querySelector("main");
        if (main !== null) {
          main.innerHTML = `<div data-reader-preview></div>${button}`;
        }
      };
      requestAnimationFrame(frame);
    },
    [FRAMES_ON_THE_PAGE_LEFT, more] as const,
  );

  await waitForTheBook(page);

  expect(await page.locator("[data-reader-preview]").count()).toBe(1);
});
