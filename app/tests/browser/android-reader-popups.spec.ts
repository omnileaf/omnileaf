import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  pixelAt,
  screenshotPixels,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";

const PHONES_ON_THEIR_SIDE = [
  { width: 844, height: 390 },
  { width: 915, height: 412 },
];
const MENU_WIDTH = 280;
const PANEL_WIDTH = 288;
const SCREEN_EDGE_GAP = 16;
const ABOVE_THE_BUTTONS = 24;
const CHOICE_ICON = 20;
const ICON_TO_WORDS = 12;
const MENU_WORDS_INSET = 16;
const MENU_RULE_INSET = 16;
const MENU_RULE_GAP = 4;
const MENU_FIRST_CHOICE_TOP = 32;
const PANEL_WORDS_INSET = 16;
const PRESSED_STATE_FILL = "rgba(222, 232, 223, 0.1)";
const HELD_ICON_FILL = "rgba(164, 174, 165, 0.1)";
const BLACK = [0, 0, 0, 255];
const PAGE_MARGIN_INSET = 4;
const UNLIT_PAGE_RED = 0xf4;
const UNLIT_PAGE_BLUE = 0xea;

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function quickSettings(page: Page) {
  return page.getByRole("group", { name: "Quick settings" });
}

async function wordsStartOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node !== null && (node.textContent ?? "").trim() === "") {
      node = walker.nextNode();
    }
    if (node === null) {
      throw new Error("the element drew no words");
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().x;
  });
}

test.describe(
  "The reader's Direction menu and Light panel on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's phone bar");
    });

    test("opens Direction as a 280px menu 16px from the screen's edge and 24px above the buttons, the button lit", async ({
      page,
    }) => {
      await openBook(page);
      const direction = quickSettings(page).getByRole("button").first();
      const pill = direction.locator("[data-pill]");
      const restingPill = await pill.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );

      await pressControl(direction);
      const menu = page.getByRole("menu", { name: "Reading direction" });
      await settle(menu);
      const box = await boxOf(menu);
      const buttons = await boxOf(quickSettings(page));

      expect(Math.round(box.width)).toBe(MENU_WIDTH);
      expect(Math.round(box.x)).toBe(SCREEN_EDGE_GAP);
      expect(Math.round(buttons.y - (box.y + box.height))).toBe(
        ABOVE_THE_BUTTONS,
      );
      await expect(pill).not.toHaveCSS("background-color", restingPill);
    });

    test("keeps Direction's words muted while its menu is open, and leads each choice with a 20px icon 12px before its words", async ({
      page,
    }) => {
      await openBook(page);
      const direction = quickSettings(page).getByRole("button").first();
      const name = direction.getByText("Left to right", { exact: true }).last();
      const restingInk = await name.evaluate(
        (element) => getComputedStyle(element).color,
      );

      await pressControl(direction);
      const menu = page.getByRole("menu", { name: "Reading direction" });
      await settle(menu);
      const choice = menu.getByRole("menuitemradio", { name: "Right to left" });
      const icon = await boxOf(choice.locator("svg, [data-icon]").first());
      const wordsStart = await wordsStartOf(choice);

      await expect(name).toHaveCSS("color", restingInk);
      expect(Math.round(icon.width)).toBe(CHOICE_ICON);
      expect(Math.round(wordsStart - (icon.x + icon.width))).toBe(
        ICON_TO_WORDS,
      );
    });

    test("sets Direction's heading and note 16px inside the menu, under a rule 16px in from its sides", async ({
      page,
    }) => {
      await openBook(page);

      await pressControl(quickSettings(page).getByRole("button").first());
      const menu = page.getByRole("menu", { name: "Reading direction" });
      await settle(menu);
      const box = await boxOf(menu);
      const heading = menu.getByText("Reading direction", { exact: true });
      const note = menu.getByText(/^Remembered for /);
      const rule = await boxOf(menu.getByRole("separator"));
      const firstChoice = await boxOf(menu.getByRole("menuitemradio").first());
      const lastChoice = await boxOf(menu.getByRole("menuitemradio").last());

      expect(Math.round((await wordsStartOf(heading)) - box.x)).toBe(
        MENU_WORDS_INSET,
      );
      expect(Math.round((await wordsStartOf(note)) - box.x)).toBe(
        MENU_WORDS_INSET,
      );
      expect(Math.round(firstChoice.y - box.y)).toBe(MENU_FIRST_CHOICE_TOP);
      expect(Math.round(rule.x - box.x)).toBe(MENU_RULE_INSET);
      expect(Math.round(box.x + box.width - (rule.x + rule.width))).toBe(
        MENU_RULE_INSET,
      );
      expect(Math.round(rule.y - (lastChoice.y + lastChoice.height))).toBe(
        MENU_RULE_GAP,
      );
    });

    test("draws Direction's button pressed while its menu is open, its icon still muted", async ({
      page,
    }) => {
      await openBook(page);
      const direction = quickSettings(page).getByRole("button").first();
      const icon = direction.locator("[data-pill] > *").first();
      const restingIcon = await icon.evaluate(
        (element) => getComputedStyle(element).color,
      );

      await pressControl(direction);
      await settle(page.getByRole("menu", { name: "Reading direction" }));

      await expect(direction.locator("[data-pill]")).toHaveCSS(
        "background-color",
        PRESSED_STATE_FILL,
      );
      await expect(icon).toHaveCSS("color", restingIcon);
    });

    test("sets Light's words 16px inside its panel", async ({ page }) => {
      await openBook(page);

      await pressControl(
        quickSettings(page).getByRole("button", { name: "Light" }),
      );
      const panel = page.getByRole("dialog", {
        name: "Light, for this reader only",
      });
      await settle(panel);
      const box = await boxOf(panel);
      const title = await boxOf(panel.getByText("Light, for this reader only"));

      expect(Math.round(title.x - box.x)).toBe(PANEL_WORDS_INSET);
      expect(Math.round(box.x + box.width - (title.x + title.width))).toBe(
        PANEL_WORDS_INSET,
      );
    });

    test("opens Light as a 288px panel 16px from the screen's edge and 24px above the buttons, its words as the board sets them", async ({
      page,
    }) => {
      await openBook(page);

      await pressControl(
        quickSettings(page).getByRole("button", { name: "Light" }),
      );
      const panel = page.getByRole("dialog", {
        name: "Light, for this reader only",
      });
      await settle(panel);
      const box = await boxOf(panel);
      const buttons = await boxOf(quickSettings(page));

      expect(Math.round(box.width)).toBe(PANEL_WIDTH);
      expect(Math.round(viewportOf(page).width - (box.x + box.width))).toBe(
        SCREEN_EDGE_GAP,
      );
      expect(Math.round(buttons.y - (box.y + box.height))).toBe(
        ABOVE_THE_BUTTONS,
      );
      await expect(panel.getByText("Light, for this reader only")).toHaveCSS(
        "font-weight",
        "500",
      );
      await expect(panel.getByText("Brightness")).toHaveCSS(
        "font-weight",
        "400",
      );
      await expect(panel.getByText("Light, for this reader only")).toHaveCSS(
        "letter-spacing",
        "0.1px",
      );
      for (const label of ["Brightness", "Warmth"]) {
        await expect(panel.getByText(label)).toHaveCSS(
          "letter-spacing",
          "0.25px",
        );
      }
    });

    test("keeps the black ground around the page black at the warmest light", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        window.localStorage.setItem(
          "omnileaf.readerSettings.all",
          JSON.stringify({
            light: { isOn: true, brightness: 100, warmth: 100 },
          }),
        );
      });
      await openBook(page);
      const shown = page.getByRole("img", { name: "Page 1", exact: true });
      await expect(shown).toBeVisible();
      const top = (await boxOf(shown)).y;

      const pixels = await screenshotPixels(page, {
        x: 1,
        y: Math.floor(top / 2),
        width: 1,
        height: 1,
      });

      const pageBox = await boxOf(shown);
      const onPage = await screenshotPixels(page, {
        x: Math.ceil(pageBox.x) + PAGE_MARGIN_INSET,
        y: Math.ceil(pageBox.y) + PAGE_MARGIN_INSET,
        width: 1,
        height: 1,
      });

      expect(top).toBeGreaterThan(1);
      expect(pixelAt(pixels, 0, 0)).toEqual(BLACK);
      const [red = 0, , blue = 0] = pixelAt(onPage, 0, 0);
      expect(blue).toBeLessThan(UNLIT_PAGE_BLUE);
      expect(red - blue).toBeGreaterThan(UNLIT_PAGE_RED - UNLIT_PAGE_BLUE);
    });
  },
);

for (const sideways of PHONES_ON_THEIR_SIDE) {
  test.describe(
    `The reader's Direction menu on an Android phone on its side ${String(sideways.width)} wide`,
    { tag: "@native" },
    () => {
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's menus");
      });

      test.use({
        viewport: sideways,
      });

      test("sets its heading, choices and note at one inset, its rule and icons as the phone's", async ({
        page,
      }) => {
        await openBook(page);

        await pressControl(quickSettings(page).getByRole("button").first());
        const menu = page.getByRole("menu", { name: "Reading direction" });
        await settle(menu);
        const box = await boxOf(menu);
        const heading = menu.getByText("Reading direction", { exact: true });
        const note = menu.getByText(/^Remembered for /);
        const other = menu.getByRole("menuitemradio", {
          name: "Right to left",
        });
        const icon = await boxOf(other.locator("svg, [data-icon]").first());
        const rule = await boxOf(menu.getByRole("separator"));

        expect(Math.round((await wordsStartOf(heading)) - box.x)).toBe(
          MENU_WORDS_INSET,
        );
        expect(Math.round((await wordsStartOf(note)) - box.x)).toBe(
          MENU_WORDS_INSET,
        );
        expect(Math.round(icon.x - box.x)).toBe(MENU_WORDS_INSET);
        expect(Math.round(icon.width)).toBe(CHOICE_ICON);
        expect(
          Math.round((await wordsStartOf(other)) - (icon.x + icon.width)),
        ).toBe(ICON_TO_WORDS);
        expect(Math.round(rule.x - box.x)).toBe(MENU_RULE_INSET);
        expect(Math.round(box.x + box.width - (rule.x + rule.width))).toBe(
          MENU_RULE_INSET,
        );
        expect(Math.round(box.width)).not.toBe(MENU_WIDTH);
      });
    },
  );
}

test.describe(
  "The reader's back arrow on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's phone bar");
    });

    test("tightens the held back arrow to 8 over the muted colour, its pointer held", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openBook(page);
      const back = page.getByRole("link", { name: /^Back to / });
      await expect(back).toBeVisible();
      await back.evaluate((element) => {
        element.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          { capture: true },
        );
      });
      const box = await boxOf(back);

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();

      await expect
        .poll(() =>
          back.evaluate((element) => {
            const style = getComputedStyle(element);
            return [
              element.hasAttribute("data-pointer-down"),
              style.borderStartStartRadius,
              style.borderEndEndRadius,
              style.backgroundImage,
            ];
          }),
        )
        .toEqual([
          true,
          "8px",
          "8px",
          `linear-gradient(${HELD_ICON_FILL}, ${HELD_ICON_FILL})`,
        ]);
      await page.mouse.up();
    });
  },
);
