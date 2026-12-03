import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const ROW_START = 16;
const ONE_LINE_ROW = 56;
const TWO_LINE_ROW = 72;
const LEFT_SWIPE_CHOICES = ["Bookmark", "Mark read", "Nothing"] as const;

test.describe(
  "Settings > Reader on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets the reading mode and tap zones as flush two-line rows that open a choice dialog", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const mode = page.getByRole("button", { name: /^Reading mode/ });
      const zones = page.getByRole("button", { name: /^Tap zones/ });

      await expect(mode).toHaveAttribute("aria-haspopup", "dialog");
      await expect(mode).toHaveText("Reading mode Automatic");
      await expect(zones).toContainText("Edges");
      expect((await boxOf(zones)).x).toBe(0);
      await expect(mode.getByText("Reading mode")).toHaveCSS(
        "letter-spacing",
        "0.5px",
      );
      await expect(page.getByRole("combobox")).toHaveCount(0);

      await zones.click();
      await page
        .getByRole("dialog", { name: "Tap zones" })
        .getByRole("radio", { name: "L shape" })
        .click();
      await expect(zones).toContainText("L shape");
    });

    test("explains Automatic under its option in the reading mode dialog", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      await page.getByRole("button", { name: /^Reading mode/ }).click();
      const automatic = page
        .getByRole("dialog", { name: "Reading mode" })
        .getByRole("radio", { name: "Automatic" });
      const hint = "Picks paged or long strip from the details and the pages.";

      await expect(automatic.getByText(hint)).toBeVisible();
      await expect(automatic).toHaveAccessibleDescription(hint);
    });

    test("draws no card around any section and heads End of a book in the accent at 14px", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const heading = page.getByRole("heading", { name: "End of a book" });
      const skip = page.getByRole("switch", { name: "Skip Up next" });

      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS("padding-top", "16px");
      expect((await boxOf(heading)).height).toBe(44);
      expect((await boxOf(skip)).x).toBe(0);
      await expect(skip).toHaveCSS("border-top-width", "0px");
      expect((await boxOf(skip.getByText("Skip Up next"))).x).toBe(ROW_START);
    });

    test("sets Swiping a book as two choice rows under an accent heading, between End of a book and Smart features", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const heading = page.getByRole("heading", { name: "Swiping a book" });
      const right = page.getByRole("button", { name: /^Swipe right/ });
      const left = page.getByRole("button", { name: /^Swipe left/ });

      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(right).toContainText("Mark read");
      await expect(left).toContainText("Bookmark");
      const above = await boxOf(
        page.getByRole("switch", { name: "Skip Up next" }),
      );
      const below = await boxOf(
        page.getByRole("heading", { name: "Smart features" }),
      );
      expect((await boxOf(heading)).y).toBeGreaterThan(above.y);
      expect((await boxOf(left)).y).toBeLessThan(below.y);
      await expect(page.getByText(/^In a series’ list on a phone/)).toHaveCount(
        0,
      );
    });

    test("chooses what a swipe left does from Bookmark, Mark read or Nothing", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const left = page.getByRole("button", { name: /^Swipe left/ });

      await left.click();
      const choices = page
        .getByRole("dialog", { name: "Swipe left" })
        .getByRole("radio");
      await expect(choices).toHaveCount(LEFT_SWIPE_CHOICES.length);
      for (const [index, name] of LEFT_SWIPE_CHOICES.entries()) {
        await expect(choices.nth(index)).toHaveAccessibleName(name);
      }
      await expect(choices.first()).toBeChecked();
      await choices.last().click();

      await expect(left).toContainText("Nothing");
      expect(
        await page.evaluate(() =>
          localStorage.getItem("omnileaf.swipeTowardStart"),
        ),
      ).toBe("nothing");
    });

    test("sets the tap guide and its replay as flush one-line rows, and offers no resume notice", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const guide = page.getByRole("switch", { name: "Tap guide" });
      const again = page.getByRole("button", { name: "Replay the tap guide" });
      const resume = page.getByRole("switch", {
        name: "Show the resume notice",
      });

      await expect(guide).toBeVisible();
      await expect(resume).toHaveCount(0);
      for (const row of [guide, again]) {
        expect((await boxOf(row)).x).toBe(0);
        await expect(row).toHaveCSS("border-top-width", "0px");
      }
      expect((await boxOf(guide.getByText("Tap guide"))).x).toBe(ROW_START);
      expect((await boxOf(again.getByText("Replay the tap guide"))).x).toBe(
        ROW_START,
      );
      await expect(guide).toHaveAccessibleDescription("");
      await expect(again).toHaveAccessibleDescription("");
    });

    test("sets Smart features flush, its switches level with the other rows", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const heading = page.getByRole("heading", { name: "Smart features" });
      const speed = page.getByRole("switch", {
        name: "Learn my reading speed",
      });

      expect((await boxOf(heading)).height).toBe(44);
      expect((await boxOf(speed)).x).toBe(0);
      await expect(speed).toHaveCSS("border-top-width", "0px");
      expect((await boxOf(speed.getByText("Learn my reading speed"))).x).toBe(
        ROW_START,
      );
    });

    test("leaves the auto scroll speed to the reader", async ({ page }) => {
      await page.goto("/settings/reading");

      await expect(
        page.getByRole("heading", { name: "End of a book" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Auto scroll" }),
      ).toHaveCount(0);
      await expect(page.getByRole("slider")).toHaveCount(0);
    });

    test("gives the one-line rows a 56px floor and the two-line rows a 72px one", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const oneLine = [
        page.getByRole("switch", { name: "Tap guide" }),
        page.getByRole("button", { name: "Replay the tap guide" }),
        page.getByRole("switch", { name: "Volume keys turn pages" }),
        page.getByRole("switch", { name: "Keep the screen on" }),
      ];
      const twoLine = [
        page.getByRole("button", { name: /^Tap zones/ }),
        page.getByRole("switch", { name: "Skip Up next" }),
      ];

      for (const row of oneLine) {
        await expect(row).toHaveCSS("min-height", `${String(ONE_LINE_ROW)}px`);
      }
      for (const row of twoLine) {
        await expect(row).toHaveCSS("min-height", `${String(TWO_LINE_ROW)}px`);
      }
    });

    test("sets a short one-line row 56px tall and a short two-line row 72px", async ({
      page,
    }) => {
      await page.goto("/settings/reading");

      const oneLine = await boxOf(
        page.getByRole("switch", { name: "Tap guide" }),
      );
      const twoLine = await boxOf(
        page.getByRole("button", { name: /^Tap zones/ }),
      );

      expect([oneLine.height, twoLine.height]).toEqual([
        ONE_LINE_ROW,
        TWO_LINE_ROW,
      ]);
    });
  },
);

const CHECKED_SCREENS = ["/settings/reading"] as const;

test.describe(
  "Settings > Reader checked for accessibility on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    for (const colorScheme of ["light", "dark"] as const) {
      for (const route of CHECKED_SCREENS) {
        test(`has no accessibility violations on ${route} in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await page.goto(route);
          await expect(page.getByRole("main")).toBeVisible();

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    }
  },
);
