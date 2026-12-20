import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import {
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
  type SeriesDetails,
} from "./series-shelf.ts";

type WireCreator = SeriesDetails["creators"][number];

const PHONE = { width: 390, height: 844 };
const LONG_NAME =
  "Author Whose Name Runs Far Longer Than Any Column Could Ever Hold";
const READ = { state: "read" } as const;

function creator(name: string, roles: WireCreator["roles"]): WireCreator {
  return { name, roles, seriesCount: 1 };
}

function shelfWith(creators: readonly WireCreator[]): FakeShelf {
  return new FakeShelf([READ, READ], { creators: [...creators] });
}

async function openSeries(page: Page): Promise<void> {
  await page.setViewportSize(PHONE);
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

function credits(page: Page): Locator {
  return page.locator("[data-credit]");
}

async function overflowPastColumn(page: Page): Promise<number> {
  return credits(page)
    .first()
    .evaluate((credit) => {
      const column = credit.closest("p")?.parentElement;
      if (column == null) {
        return -1;
      }
      const edge = column.getBoundingClientRect().right;
      const paintedRight = (element: Element): number => {
        let right = element.getBoundingClientRect().right;
        for (
          let clip = element.parentElement;
          clip !== null && clip !== column;
          clip = clip.parentElement
        ) {
          if (getComputedStyle(clip).overflowX !== "visible") {
            right = Math.min(right, clip.getBoundingClientRect().right);
          }
        }
        return right;
      };
      return [...column.querySelectorAll("*")].filter(
        (element) => paintedRight(element) > edge + 0.5,
      ).length;
    });
}

test.describe(
  "the creators on an Android phone's series page",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's credits");
    });

    test.describe("with a name far too long for the column", () => {
      test.use({
        backend: shelfWith([creator(LONG_NAME, ["writer"])]).backend(),
      });

      test("cuts the name with an ellipsis inside the column and keeps it whole for assistive tech", async ({
        page,
      }) => {
        await openSeries(page);
        const cut = credits(page).first().locator("[data-credit-words]");

        expect(await overflowPastColumn(page)).toBe(0);
        await expect(cut).toHaveCSS("text-overflow", "ellipsis");
        expect(
          await cut.evaluate((words) => words.scrollWidth > words.clientWidth),
        ).toBe(true);
        await expect(
          page.getByRole("paragraph").filter({ has: credits(page).first() }),
        ).toMatchAriaSnapshot(`- paragraph: "Story: ${LONG_NAME}"`);
      });
    });

    test.describe("with a long name before more creators", () => {
      test.use({
        backend: shelfWith([
          creator("Author A", ["writer"]),
          creator(LONG_NAME, ["penciller"]),
          creator("Author B", ["penciller"]),
        ]).backend(),
      });

      test("keeps the more button whole and tappable after the cut name", async ({
        page,
      }) => {
        await openSeries(page);
        const more = page.getByRole("button", { name: /\+1 more/ });

        expect(await overflowPastColumn(page)).toBe(0);
        await expect(more).toBeVisible();
        const box = await more.boundingBox();
        const onTop = await more.evaluate((button) => {
          const { left, top, width, height } = button.getBoundingClientRect();
          return button.contains(
            document.elementFromPoint(left + width / 2, top + height / 2),
          );
        });
        expect(box?.width ?? 0).toBeGreaterThan(0);
        expect(onTop).toBe(true);
      });
    });

    test.describe("with short names on one line", () => {
      test.use({
        backend: shelfWith([
          creator("A", ["writer"]),
          creator("C", ["penciller"]),
        ]).backend(),
      });

      test("sets a space between two roles on the same line", async ({
        page,
      }) => {
        await openSeries(page);
        const [first, second] = await Promise.all([
          credits(page).nth(0).boundingBox(),
          credits(page).nth(1).boundingBox(),
        ]);

        expect(first?.y).toBe(second?.y);
        expect(
          (second?.x ?? 0) - ((first?.x ?? 0) + (first?.width ?? 0)),
        ).toBeGreaterThan(2);
      });
    });
  },
);
