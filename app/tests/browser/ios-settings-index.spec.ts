import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MISSING_COMICS,
  test,
  tokenColour,
} from "./fixtures.ts";

const STATUS_BAR = 47;
const TITLE_ROOM = 10;
const BAR_ROW = 44;
const SECTION_ROW = 52;
const ATTENTION_ROW = 72;

test.use({ backend: DEFAULT_BACKEND });

test.describe("the Settings index on an iPhone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "ios", "iOS's grouped list");
    await page.addInitScript((inset) => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = `:root { --system-inset-top: ${String(inset)}px; }`;
        document.head.append(style);
      });
    }, STATUS_BAR);
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("gives each section a 52-point row", async ({ page }) => {
    const heights = await page
      .getByRole("main")
      .getByRole("listitem")
      .evaluateAll((rows) =>
        rows.map((row) => row.getBoundingClientRect().height),
      );

    expect(new Set(heights)).toEqual(new Set([SECTION_ROW]));
  });

  test.describe("when something needs attention", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        missingLibraryFolders: () => [MISSING_COMICS],
      },
    });

    test("sets it on a 72-point plate rounded like the groups, in the warning's own words", async ({
      page,
    }) => {
      const card = page.getByRole("button", { name: /^Needs attention/ });
      const plate = page.locator("[data-settings-end]");
      const group = page.getByRole("main").getByRole("list").first();

      expect((await boxOf(card)).height).toBe(ATTENTION_ROW);
      await expect(plate).toHaveCSS(
        "border-radius",
        await group.evaluate((list) => getComputedStyle(list).borderRadius),
      );
      await expect(card.getByText("Needs attention")).toHaveCSS(
        "color",
        await tokenColour(page, "--warning-foreground"),
      );
    });
  });

  test("sets each group heading in 17px body type at weight 590, as written", async ({
    page,
  }) => {
    const heading = page.getByRole("heading", { level: 2, name: "App" });

    await expect(heading).toHaveCSS("font-size", "17px");
    await expect(heading).toHaveCSS("font-weight", "590");
    await expect(heading).toHaveCSS("text-transform", "none");
  });

  test("leaves the bar row and the title's own room above the large title, as every iOS top page does", async ({
    page,
  }) => {
    const title = await boxOf(page.getByRole("heading", { level: 1 }));

    expect(title.y).toBeCloseTo(STATUS_BAR + BAR_ROW + TITLE_ROOM, 0);
  });
});
