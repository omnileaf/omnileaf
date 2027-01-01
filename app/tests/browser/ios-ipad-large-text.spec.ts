import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import {
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { isCut, overlappingLines } from "./text-lines.ts";

const WINDOWS = {
  "11 inch iPad on its side": { width: 1194, height: 834 },
  "13 inch iPad upright": { width: 1024, height: 1366 },
  "13 inch iPad on its side": { width: 1366, height: 1024 },
};
const LARGE_TEXT_SCALE = 1.5;
const CHAPTERS = `/series/${sampleSeriesId(20)}`;

test.use({ backend: sampleLibraryOn("ios") });

testOnlyInItsWebview("ios");

test.beforeEach(({ page }) => {
  test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
});

for (const [device, viewport] of Object.entries(WINDOWS)) {
  for (const scale of [1, LARGE_TEXT_SCALE, LARGEST_TEXT_SCALE]) {
    test.describe(`a ${device} with text at ${String(scale)}`, () => {
      test.use({ viewport, screen: viewport });

      test("keeps a chapter's words apart and the words in Find a book whole", async ({
        page,
      }) => {
        await serveSampleArt(page);
        await setTextScale(page, scale);
        await page.goto(CHAPTERS);
        const row = page.getByRole("listitem").filter({
          has: page.getByRole("button", {
            name: "More for Chapter 1",
            exact: true,
          }),
        });
        const name = row.getByText("Chapter 1", { exact: true });
        await row.scrollIntoViewIfNeeded();

        expect(await overlappingLines(row)).toEqual([]);
        expect(await isCut(name)).toBe(false);
        expect(
          await page
            .getByRole("searchbox", { name: "Find a book" })
            .evaluate((field: HTMLInputElement) => {
              const words = document.createElement("span");
              words.textContent = field.placeholder;
              words.style.font = getComputedStyle(field).font;
              words.style.position = "fixed";
              words.style.whiteSpace = "nowrap";
              document.body.append(words);
              const { width } = words.getBoundingClientRect();
              words.remove();
              const { paddingInlineStart, paddingInlineEnd } =
                getComputedStyle(field);
              return (
                field.clientWidth -
                Number.parseFloat(paddingInlineStart) -
                Number.parseFloat(paddingInlineEnd) -
                width
              );
            }),
        ).toBeGreaterThanOrEqual(0);
      });
    });
  }
}
