import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { boxOf, expect, test } from "./fixtures.ts";
import {
  continueReading,
  designsOnAndroid,
  LONG_STRIP,
  MANGA,
} from "./android-design-screens.ts";
import { pressControl } from "./reader-book.ts";

const LIST_BELOW_TOOLS = 8;
const LIST_ABOVE_SHEET_END = 24;
const ROOM_ABOVE_WORDS = 12;
const TITLE_REACH = 194;
const PRESSED_STRENGTH = "0.12";
const CHAPTERS = sampleSeriesId(11);
const MUTED = "rgb(164, 174, 165)";
const REST_IN_MEDIUM_CONTRAST = "rgb(100, 122, 107)";
const ZONE_LINE = "2px 0px 0px 0px inset";

test.describe("the reader as designed", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone’s designs");
  });

  test.describe("a paged book", () => {
    test.use({
      backend: designsOnAndroid({ content: "designs-volume-5-started" }),
    });

    test("names the bar below the page Reader controls", async ({ page }) => {
      await continueReading(page, MANGA);

      const bar = page.getByRole("group", { name: "Reader controls" });
      await expect(bar.getByRole("slider")).toBeVisible();
      await expect(
        bar.getByRole("link", { name: /^Next chapter/ }),
      ).toBeVisible();
    });

    test("reaches 4 px past the title when it is pressed, tinting the words too", async ({
      page,
    }) => {
      await continueReading(page, MANGA);
      const trigger = page.getByRole("button", { name: /Jump to a book$/ });
      await expect(trigger).toBeVisible();

      expect((await boxOf(trigger)).width).toBeCloseTo(TITLE_REACH, 0);
      await trigger.hover();
      await page.mouse.down();
      await expect
        .poll(() =>
          trigger.evaluate((button) => {
            const layer = getComputedStyle(button, "::after");
            return {
              isTheInk:
                layer.backgroundColor === getComputedStyle(button).color,
              strength: layer.opacity,
              isOverTheWords: layer.position === "absolute",
            };
          }),
        )
        .toEqual({
          isTheInk: true,
          strength: PRESSED_STRENGTH,
          isOverTheWords: true,
        });
    });

    test("starts the jump list right under its tools and ends it above the sheet’s end", async ({
      page,
    }) => {
      await continueReading(page, MANGA);
      await page.evaluate((inset) => {
        document.documentElement.style.setProperty(
          "--system-inset-bottom",
          `${String(inset)}px`,
        );
      }, LIST_ABOVE_SHEET_END);
      await pressControl(page.getByRole("button", { name: /Jump to a book$/ }));
      const sheet = page.getByRole("dialog");
      const list = sheet.getByRole("list");
      const tools = sheet.getByRole("button", { name: /^Sort/ });
      await expect(list.getByRole("listitem").first()).toBeVisible();

      const roomAround = async () =>
        list.evaluate(
          (shown, [above, whole]) => {
            const { top, bottom } = shown.getBoundingClientRect();
            return {
              below: Math.round(
                top - (above?.getBoundingClientRect().bottom ?? 0),
              ),
              above: Math.round(
                (whole?.getBoundingClientRect().bottom ?? 0) - bottom,
              ),
            };
          },
          [await tools.elementHandle(), await sheet.elementHandle()],
        );
      await expect
        .poll(roomAround)
        .toEqual({ below: LIST_BELOW_TOOLS, above: LIST_ABOVE_SHEET_END });
    });
  });

  test.describe("the jump list", () => {
    test.describe("of chapters", () => {
      test.use({
        backend: designsOnAndroid({ content: "designs-200-chapters" }),
      });

      test("counts chapters", async ({ page }) => {
        await continueReading(page, CHAPTERS);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book$/ }),
        );

        await expect(
          page.getByRole("dialog").getByText(/ · 200 chapters$/),
        ).toBeVisible();
      });
    });

    test.describe("of volumes", () => {
      test.use({
        backend: designsOnAndroid({ content: "designs-volume-5-started" }),
      });

      test("counts books and centres the words of a row without a progress bar", async ({
        page,
      }) => {
        await continueReading(page, MANGA);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book$/ }),
        );
        const sheet = page.getByRole("dialog");
        await expect(sheet.getByText(/ · 8 books$/)).toBeVisible();

        const row = sheet
          .getByRole("link")
          .filter({ hasNot: page.locator("[role=progressbar]") })
          .filter({ hasText: /^Volume 1\b/ });
        await expect
          .poll(() =>
            row.evaluate((link) => {
              const whole = link.getBoundingClientRect();
              const first = link.firstElementChild?.getBoundingClientRect();
              const last = link.children[1]?.getBoundingClientRect();
              return Math.round(
                (first?.top ?? 0) -
                  whole.top -
                  (whole.bottom - (last?.bottom ?? 0)),
              );
            }),
          )
          .toBe(0);
      });

      test("starts the words of a row with a progress bar 12 px down", async ({
        page,
      }) => {
        await continueReading(page, MANGA);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book$/ }),
        );

        const row = page
          .getByRole("dialog")
          .getByRole("link")
          .filter({ has: page.locator("[role=progressbar]") })
          .filter({ hasText: /^Volume 5\b/ });
        await expect
          .poll(() =>
            row.evaluate((link) => {
              const first = link.firstElementChild?.getBoundingClientRect();
              return Math.round(
                (first?.top ?? 0) - link.getBoundingClientRect().top,
              );
            }),
          )
          .toBe(ROOM_ABOVE_WORDS);
      });
    });
  });

  test.describe("the quick settings", () => {
    test.use({ backend: designsOnAndroid() });

    test("mutes the icons of the directions not chosen", async ({ page }) => {
      await continueReading(page, MANGA);
      await pressControl(page.getByRole("button", { name: /^Left to right/ }));
      const choices = page.getByRole("menu").getByRole("menuitemradio");
      await expect(choices).toHaveCount(3);

      for (const choice of await choices.all()) {
        const isChosen = (await choice.getAttribute("aria-checked")) === "true";
        const icon = choice.locator("svg, [data-icon]").first();
        const words = await choice.evaluate(
          (item) => getComputedStyle(item).color,
        );
        await expect(icon).toHaveCSS("color", isChosen ? words : MUTED);
      }
    });

    test("fills the sun while the light is on", async ({ page }) => {
      await continueReading(page, MANGA);
      const light = page.getByRole("button", { name: "Light", exact: true });
      const sun = light.locator('[data-icon="sun"]');
      const drawn = () =>
        sun.evaluate((icon) => getComputedStyle(icon).maskImage);
      const outline = await drawn();

      await pressControl(light);

      await expect(light).toHaveAttribute("aria-pressed", "true");
      expect(await drawn()).not.toBe(outline);
    });
  });

  test.describe("the guide", () => {
    test.use({ backend: designsOnAndroid(), hasSeenReaderGuide: false });

    test("draws one 2 px line between two tap zones", async ({ page }) => {
      await continueReading(page, MANGA);
      await expect(page.getByRole("note")).toBeVisible();

      const zones = page.locator('main [aria-hidden="true"]', {
        has: page.locator("> div", { hasText: "Show the controls" }),
      });
      const lines = await zones.locator("> div").evaluateAll((each) =>
        each.map((zone) => {
          const style = getComputedStyle(zone);
          return [
            style.borderTopWidth,
            style.borderRightWidth,
            style.borderBottomWidth,
            style.borderLeftWidth,
            style.boxShadow.replace(/^rgb\([^)]*\) /u, ""),
          ];
        }),
      );
      expect(lines).toEqual([
        ["0px", "0px", "0px", "0px", "none"],
        ["0px", "0px", "0px", "0px", ZONE_LINE],
        ["0px", "0px", "0px", "0px", ZONE_LINE],
      ]);
    });
  });

  test.describe("a long strip opened the first time", () => {
    test.use({
      backend: designsOnAndroid({ content: "designs-strip" }),
      hasSeenReaderGuide: false,
    });

    test("shows no page count behind its note and its guide", async ({
      page,
    }) => {
      await continueReading(page, LONG_STRIP);
      const count = page.locator("[data-reader-resting-count]");
      const done = page.getByRole("button", { name: "Got it" });
      await expect(page.getByText("Opened as a long strip")).toBeVisible();
      await expect(count).toHaveCount(0);
      await done.click();
      await expect(
        page.getByRole("heading", { name: "Tap to scroll" }),
      ).toBeVisible();
      await expect(count).toHaveCount(0);

      await done.click();

      await expect(count).toBeVisible();
    });
  });

  test.describe("a long strip with more contrast", () => {
    test.use({
      backend: designsOnAndroid({
        content: "designs-strip",
        systemcontrast: "medium",
      }),
    });

    test("draws the unread part of its slider stronger", async ({ page }) => {
      await continueReading(page, LONG_STRIP);
      await page.getByRole("button", { name: "Show the controls" }).click();

      await expect(page.locator("[data-scrubber-rest]")).toHaveCSS(
        "background-color",
        REST_IN_MEDIUM_CONTRAST,
      );
    });
  });

  test.describe("a long strip", () => {
    test.use({ backend: designsOnAndroid({ content: "designs-strip" }) });

    test("calls the bars toolbars for chapters and for auto scroll", async ({
      page,
    }) => {
      await continueReading(page, LONG_STRIP);
      await page.getByRole("button", { name: "Show the controls" }).click();

      const done = page.getByRole("button", { name: "Got it" });
      await done.click();
      await expect(
        page.getByRole("heading", { name: "Tap to scroll" }),
      ).toBeVisible();
      await done.click();
      await page.getByRole("button", { name: "Show the controls" }).click();
      const chapters = page.getByRole("toolbar", { name: "Chapters" });
      const start = chapters.getByRole("button", { name: "Start auto scroll" });
      await expect(start).toBeVisible();
      await pressControl(start);

      await expect(
        page
          .getByRole("toolbar", { name: "Auto scroll" })
          .getByRole("button", { name: "Stop auto scroll" }),
      ).toBeVisible();
    });
  });
});
