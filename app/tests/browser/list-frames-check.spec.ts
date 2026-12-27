import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { framesNow, recordFrames, severalFramesDrawn } from "./list-frames.ts";

const OPENED = "/read/2";
const ROWS = 3;

/** Empties the list once, for as many drawn frames as asked, and fills it before the recorder can read the last of them. */
async function comeBackToAList(
  page: Page,
  { emptyFrames }: { readonly emptyFrames: 0 | 1 },
): Promise<void> {
  await page.setContent(`
    <html lang="en">
      <head><title>Frames</title></head>
      <body>
        <div id="ticker" style="block-size: 1px; overflow-y: scroll">
          <div style="block-size: 9px"></div>
        </div>
        <main><h1>Book</h1></main>
      </body>
    </html>
  `);
  await page.evaluate(
    ([rows, framesToDraw]) => {
      const list = document.createElement("ul");
      for (let row = 1; row <= rows; row += 1) {
        const item = document.createElement("li");
        item.innerHTML = `<a href="/read/${String(row)}">Row ${String(row)}</a>`;
        list.append(item);
      }
      const ticker = document.querySelector("#ticker") ?? document.body;
      const tick = (): void => {
        ticker.scrollTop = ticker.scrollTop === 0 ? 4 : 0;
      };
      let framesLeft: number = framesToDraw;
      ticker.addEventListener("scroll", () => {
        if (framesLeft === 0) {
          list.hidden = false;
          return;
        }
        framesLeft -= 1;
        tick();
      });
      const drawn = new IntersectionObserver((seen) => {
        if (seen.at(-1)?.boundingClientRect.height === 0) {
          list.hidden = false;
          drawn.disconnect();
        } else if (!wasEmptied) {
          wasEmptied = true;
          list.hidden = true;
          tick();
        }
      });
      let wasEmptied = false;
      window.addEventListener(
        "comeback",
        () => {
          document.querySelector("main")?.replaceChildren(list);
          drawn.observe(list);
        },
        { once: true },
      );
    },
    [ROWS, emptyFrames] as const,
  );
  await recordFrames(page, { href: OPENED });
  await page.evaluate(() => window.dispatchEvent(new Event("comeback")));
  await severalFramesDrawn(page);
}

async function rowsInEachFrame(page: Page): Promise<number[]> {
  return (await framesNow(page)).map(({ rows }) => rows);
}

for (const clock of ["running", "held"] as const) {
  test.describe(`with the page's clock ${clock}`, { tag: "@native" }, () => {
    test.beforeEach(async ({ page }) => {
      if (clock === "held") {
        await page.clock.install();
        await page.clock.pauseAt(Date.now() + 1000);
      }
    });

    test("notes the one frame a list was drawn empty in", async ({ page }) => {
      await comeBackToAList(page, { emptyFrames: 1 });

      const drawn = await rowsInEachFrame(page);
      expect(drawn.filter((rows) => rows !== ROWS)).toEqual([0]);
    });

    test("notes nothing of a list emptied after a frame and filled before the next was drawn", async ({
      page,
    }) => {
      await comeBackToAList(page, { emptyFrames: 0 });

      const drawn = await rowsInEachFrame(page);
      expect(drawn.filter((rows) => rows !== ROWS)).toEqual([]);
    });
  });
}
