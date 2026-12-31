import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  targetOf,
  test as base,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: ["Seinen", "Sea"], edited: null },
  summary: { fromFile: "A lighthouse keeper's apprentice.", edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

const EDITED = {
  ...DETAILS,
  title: { ...DETAILS.title, edited: "The Harbour Gate" },
  people: {
    fromFile: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author C", roles: ["penciller"] },
    ],
    edited: null,
  },
  tags: {
    fromFile: ["Seinen", "Sea"],
    edited: ["Seinen", "Sea", "Slice of life"],
  },
  summary: {
    fromFile:
      "A lighthouse keeper's apprentice spends every winter writing letters to a sister across the northern sea.",
    edited: null,
  },
} satisfies SeriesDetails;

const BAR_HEIGHT = 56;
const PAGE_INSET = 16;
const EDITED_ROOM = 32;
const SHORT_SCREEN = { width: 390, height: 600 };
const NARROW_SCREEN = { width: 320, height: 700 };

const test = base.extend<{ detailEdits: { details: SeriesDetails } }>({
  detailEdits: async ({ platform }, use) => {
    test.skip(platform !== "android", "Android's top app bar");
    await use({ details: DETAILS });
  },
  backend: async ({ detailEdits }, use) => {
    const shelf = new FakeShelf([{ state: "notStarted" }]);
    await use({
      ...shelf.backend(),
      keepsDetailEdits: () => true,
      seriesDetails: () => detailEdits.details,
    });
  },
});

test.describe("Edit details on an Android phone", { tag: "@native" }, () => {
  async function open(page: Page, words = english) {
    await page.goto(`/series/${SERIES_ID}`);
    await openFromSeries(page, words);
  }

  async function openFromSeries(page: Page, words: typeof english) {
    await page
      .getByRole("button", {
        name: words.series_book_more.replace("{title}", SERIES_TITLE),
        exact: true,
      })
      .click();
    await page
      .getByRole("menuitem", {
        name: words.edit_details_menu,
      })
      .click();
    await expect(
      page.getByRole("textbox", { name: words.edit_details_title }),
    ).toBeVisible();
  }

  async function systemBack(page: Page): Promise<void> {
    await page.evaluate(() => {
      history.back();
    });
  }

  async function submitTo(page: Page, path: string): Promise<void> {
    await page.evaluate((url) => {
      const form = document.createElement("form");
      form.action = url;
      const submit = document.createElement("button");
      submit.textContent = `Open ${url}`;
      form.append(submit);
      document.querySelector("main")?.append(form);
    }, path);
    await page
      .getByRole("button", { name: `Open ${path}`, exact: true })
      .click();
    await expect(page).toHaveURL(path);
  }

  async function browserForward(page: Page): Promise<void> {
    await page.evaluate(() => {
      history.forward();
    });
  }

  test("preserves both Forward entries when keeping or discarding an editor draft", async ({
    page,
  }) => {
    const seriesUrl = `/series/${SERIES_ID}`;
    const editorUrl = `${seriesUrl}/edit`;
    const title = page.getByRole("textbox", { name: "Title" });
    const dialog = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    const keep = dialog.getByRole("button", { name: "Keep editing" });
    await open(page);
    await submitTo(page, seriesUrl);
    const seriesEntry = await page.evaluate(() => navigation.currentEntry?.key);
    await submitTo(page, "/settings");
    const settingsEntry = await page.evaluate(
      () => navigation.currentEntry?.key,
    );
    await systemBack(page);
    await expect(page).toHaveURL(seriesUrl);
    await systemBack(page);
    await expect(page).toHaveURL(editorUrl);
    await title.fill("The Harbour Gate");

    await browserForward(page);
    await expect(dialog).toBeVisible();
    await keep.click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(editorUrl);
    await expect(title).toHaveValue("The Harbour Gate");

    await browserForward(page);
    await expect(dialog).toBeVisible();
    await systemBack(page);
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(editorUrl);
    await systemBack(page);
    await expect(dialog).toBeVisible();
    await keep.click();
    await expect(dialog).toBeHidden();

    await browserForward(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Discard", exact: true }).click();

    await expect(page).toHaveURL(seriesUrl);
    expect(await page.evaluate(() => navigation.currentEntry?.key)).toBe(
      seriesEntry,
    );
    await browserForward(page);
    await expect(page).toHaveURL("/settings");
    expect(await page.evaluate(() => navigation.currentEntry?.key)).toBe(
      settingsEntry,
    );

    await systemBack(page);
    await expect(page).toHaveURL(seriesUrl);
    await systemBack(page);
    await expect(title).toHaveValue(SERIES_TITLE);
    await title.fill("A new draft");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeVisible();
  });

  async function editFromSettings(page: Page): Promise<Locator> {
    await page.goto("/settings");
    await page.goto(`/series/${SERIES_ID}/edit`);
    const title = page.getByRole("textbox", { name: "Title" });
    await title.fill("The Harbour Gate");
    return title;
  }

  test("warns before document Back after Keep editing on a direct entry", async ({
    page,
  }) => {
    const title = await editFromSettings(page);
    const dialog = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toBeHidden();

    const warning = page.waitForEvent("dialog", { timeout: 5000 });
    const back = systemBack(page);
    const nativeDialog = await warning;
    await nativeDialog.dismiss();
    await back;

    expect(nativeDialog.type()).toBe("beforeunload");
    await expect(page).toHaveURL(`/series/${SERIES_ID}/edit`);
    await expect(title).toHaveValue("The Harbour Gate");
  });

  test("Discard replaces a direct editor entry so Back returns to Settings", async ({
    page,
  }) => {
    await editFromSettings(page);
    const dialog = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });

    await page.getByRole("button", { name: "Close", exact: true }).click();
    await dialog.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(
      page.getByRole("button", {
        name: `More for ${SERIES_TITLE}`,
        exact: true,
      }),
    ).toBeVisible();
    await page.goBack();

    await expect(page).toHaveURL("/settings");
  });

  test("names the title being typed, not the saved one, when asking to discard", async ({
    page,
  }) => {
    await open(page);
    await page
      .getByRole("textbox", { name: "Title" })
      .fill("  The Harbour Gate ");
    const dialog = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });

    await page.getByRole("button", { name: "Close", exact: true }).click();

    await expect(
      dialog.getByText("The Harbour Gate", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(SERIES_TITLE, { exact: true })).toHaveCount(
      0,
    );
  });

  for (const { mode, words, activate } of [
    {
      mode: "a touch on a narrow phone with 200% localized text",
      words: pseudo,
      activate: (button: Locator) => button.tap(),
    },
    {
      mode: "the keyboard at ordinary text size",
      words: english,
      activate: (button: Locator) => button.press("Enter"),
    },
    {
      mode: "a pointer at ordinary text size",
      words: english,
      activate: (button: Locator) => button.click(),
    },
  ]) {
    test(`keeps the draft and asks again on Back after Keep editing with ${mode}`, async ({
      page,
    }) => {
      if (words === pseudo) {
        await page.setViewportSize({ width: 320, height: 844 });
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.language", "en-XA");
        });
      }
      await open(page, words);
      const draft = "The Harbour Gate";
      const title = page.getByRole("textbox", {
        name: words.edit_details_title,
      });
      await title.fill(draft);
      const editorUrl = page.url();
      const close = page.getByRole("button", {
        name: words.edit_details_close,
      });
      const dialog = page.getByRole("alertdialog", {
        name: words.edit_details_discard_title,
      });
      const keep = dialog.getByRole("button", {
        name: words.edit_details_keep_editing,
      });
      const discard = dialog.getByRole("button", {
        name: words.edit_details_discard,
        exact: true,
      });

      await activate(close);
      await expect(dialog).toBeVisible();
      await activate(keep);

      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(editorUrl);
      await expect(title).toHaveValue(draft);

      await systemBack(page);
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(editorUrl);

      await systemBack(page);
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(editorUrl);
      await expect(title).toHaveValue(draft);

      await systemBack(page);
      await expect(dialog).toBeVisible();
      await activate(discard);

      await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`, "u"));
      await expect(dialog).toBeHidden();
      await openFromSeries(page, words);
      await expect(title).toHaveValue(SERIES_TITLE);
    });
  }

  test("sets Save as an accent text button with no fill", async ({ page }) => {
    await open(page);
    const save = page.getByRole("button", { name: "Save" });

    await expect(save).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(save).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
    await expect(save).toHaveCSS("font-size", "14px");
    await expect(save).toHaveCSS("font-weight", "500");
  });

  test("sets the title at 22px on a 28px line beside a 40px close button", async ({
    page,
  }) => {
    await open(page);
    const title = page.getByRole("heading", { name: "Edit details" });
    const close = page.getByRole("button", { name: "Close" });

    await expect(title).toHaveCSS("font-size", "22px");
    await expect(title).toHaveCSS("line-height", "28px");
    await expect(title).toHaveCSS("font-weight", "400");
    expect(await boxOf(close)).toMatchObject({ width: 40, height: 40 });
  });

  test("gives Close and Save a 48px touch area around their 40px look", async ({
    page,
  }) => {
    await open(page);
    const close = page.getByRole("button", { name: "Close" });
    const save = page.getByRole("button", { name: "Save" });

    expect(await boxOf(close)).toMatchObject({ width: 40, height: 40 });
    expect(await boxOf(save)).toMatchObject({ height: 40 });
    expect(await targetOf(close)).toMatchObject({ width: 48, height: 48 });
    expect((await targetOf(save)).height).toBe(48);
  });

  test("sets the fields on the page with no card and no rules between them", async ({
    page,
  }) => {
    await open(page);

    await expect(page.locator("main section").first()).toHaveCSS(
      "border-top-width",
      "0px",
    );
  });

  test("draws Title and Summary as outlined boxes with a 4px corner and the label sitting on the top edge", async ({
    page,
  }) => {
    await open(page);

    for (const name of ["Title", "Summary"]) {
      const box = page
        .locator("[data-slot='outlined-field']")
        .filter({ has: page.getByRole("textbox", { name }) });
      const label = page.locator("label", {
        hasText: new RegExp(`^${name}$`),
      });
      const boxBox = await boxOf(box);
      const labelBox = await boxOf(label);

      await expect(box).toHaveCSS("border-top-left-radius", "4px");
      expect(boxBox.height).toBeGreaterThanOrEqual(56);
      expect(
        Math.abs(labelBox.y + labelBox.height / 2 - boxBox.y),
      ).toBeLessThanOrEqual(1);
      await expect(label).toHaveCSS("font-size", "12px");
      await expect(label).toHaveCSS("letter-spacing", "0.4px");
    }
    expect(
      (
        await boxOf(
          page
            .locator("[data-slot='outlined-field']")
            .filter({ has: page.getByRole("textbox", { name: "Title" }) }),
        )
      ).height,
    ).toBe(56);
  });

  test("draws each tag as a 32px chip with an 8px corner and an 18px Material cross", async ({
    page,
  }) => {
    await open(page);
    const remove = page
      .getByRole("group", { name: "Tags" })
      .getByRole("button", { name: "Remove Seinen" });
    const chip = remove.locator("xpath=..");

    expect((await boxOf(chip)).height).toBeCloseTo(32, 0);
    await expect(chip).toHaveCSS("border-top-left-radius", "8px");
    expect(
      await chip.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain(
      `${await tokenColour(page, "--native-color-button-outline-edge")} 0px 0px 0px 1px inset`,
    );
    expect((await boxOf(remove.locator("[data-icon='x']"))).width).toBeCloseTo(
      18,
      0,
    );
    await expect(chip.locator("svg")).toHaveCount(0);
  });

  test("draws Show all as a chip with its outline inside 16px on both sides", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = {
      ...DETAILS,
      people: {
        fromFile: Array.from({ length: 12 }, (_, index) => ({
          name: `Author ${String(index + 1)}`,
          roles: ["writer"],
        })),
        edited: null,
      },
    };
    await open(page);
    const more = page
      .getByRole("group", { name: "People" })
      .getByRole("button", { name: "Show all 12" });

    await expect(more).toHaveCSS("padding-inline-start", "16px");
    await expect(more).toHaveCSS("padding-inline-end", "16px");
    await expect(more).toHaveCSS("border-top-width", "0px");
    expect(
      await more.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain(
      `${await tokenColour(page, "--native-color-button-outline-edge")} 0px 0px 0px 1px inset`,
    );
  });

  function wordsOf(chip: Locator): Promise<{ x: number }> {
    return chip.evaluate((element) => {
      const words = [...element.childNodes].find(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (words === undefined) {
        throw new Error("the chip holds no words");
      }
      const range = document.createRange();
      range.selectNodeContents(words);
      return { x: range.getBoundingClientRect().x };
    });
  }

  test("starts Add a person's and Add a tag's plus 8px in, in the accent, and their words 34px in", async ({
    page,
  }) => {
    await open(page);

    for (const name of ["Add a person", "Add a tag"]) {
      const add = page.getByRole("button", { name });
      const plus = add.locator("[data-icon='plus']");
      const [chip, plusBox, words] = await Promise.all([
        boxOf(add),
        boxOf(plus),
        wordsOf(add),
      ]);

      expect(plusBox.x - chip.x).toBeCloseTo(8, 0);
      expect(words.x - chip.x).toBeCloseTo(34, 0);
      await expect(plus).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
    }
  });

  test("keeps a tag when its name is tapped and takes it off from its ✕", async ({
    page,
  }) => {
    await open(page);
    const tags = page.getByRole("group", { name: "Tags" });

    await tags.getByText("Seinen", { exact: true }).click();
    await expect(tags.getByText("Seinen", { exact: true })).toBeVisible();
    await tags.getByRole("button", { name: "Remove Seinen" }).click();

    await expect(tags.getByText("Seinen", { exact: true })).toHaveCount(0);
    await expect(tags.getByText("Sea", { exact: true })).toBeVisible();
  });

  test("sets a tag's ✕ as a 24px button with a 48px touch area, 4px from the chip's end and the name 12px in", async ({
    page,
  }) => {
    await open(page);
    const remove = page
      .getByRole("group", { name: "Tags" })
      .getByRole("button", { name: "Remove Seinen" });
    const chip = await boxOf(remove.locator("xpath=.."));
    const cross = await boxOf(remove);
    const name = await wordsOf(remove.locator("xpath=.."));

    expect(cross).toMatchObject({ width: 24, height: 24 });
    expect(await targetOf(remove)).toMatchObject({ width: 48, height: 48 });
    expect(chip.x + chip.width - (cross.x + cross.width)).toBeCloseTo(4, 0);
    expect(name.x - chip.x).toBeCloseTo(12, 0);
  });

  test("names each person's ✕ for the person and their role, and reads the chip's words once", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const people = page.getByRole("group", { name: "People" });

    await expect(people.getByRole("button")).toHaveText(["", "", /Add/u]);
    await expect(
      people.getByRole("button", { name: "Remove Author A as story" }),
    ).toBeVisible();
    await expect(
      people.getByRole("button", { name: "Remove Author C as art" }),
    ).toBeVisible();
    await expect(people.getByText("Story · Author A")).toBeVisible();
  });

  test("moves the focus to the next tag's ✕ when one is taken off from the keyboard, and to Add a tag once none is left", async ({
    page,
  }) => {
    await open(page);
    const tags = page.getByRole("group", { name: "Tags" });
    await tags.getByRole("button", { name: "Remove Seinen" }).focus();

    await page.keyboard.press("Enter");
    await expect(
      tags.getByRole("button", { name: "Remove Sea", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");

    await expect(page.getByRole("button", { name: "Add a tag" })).toBeFocused();
  });

  test("moves the focus to the tag before when the last tag is taken off from the keyboard", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const tags = page.getByRole("group", { name: "Tags" });
    await tags.getByRole("button", { name: "Remove Slice of life" }).focus();

    await page.keyboard.press("Enter");

    await expect(
      tags.getByRole("button", { name: "Remove Sea", exact: true }),
    ).toBeFocused();
    await expect(tags.getByText("Slice of life", { exact: true })).toHaveCount(
      0,
    );
  });

  test("sets each field's From the file line 16px in from both edges at 0.4px tracking", async ({
    page,
  }) => {
    await open(page);
    const note = noteUnder(fieldBox(page, "Summary"));

    await expect(note).toHaveCSS("padding-left", "16px");
    await expect(note).toHaveCSS("padding-right", "16px");
    await expect(note).toHaveCSS("letter-spacing", "0.4px");
  });

  for (const name of ["Add a person", "Add a tag"]) {
    test(`draws ${name} as a 32px outlined button, 8px before its plus and 16px after its words, with an 18px Material plus`, async ({
      page,
    }) => {
      await open(page);
      const add = page.getByRole("button", { name, exact: true });

      expect((await boxOf(add)).height).toBeCloseTo(32, 0);
      await expect(add).toHaveCSS("padding-left", "8px");
      await expect(add).toHaveCSS("padding-right", "16px");
      await expect(add).toHaveCSS("border-top-left-radius", "8px");
      expect(
        (await boxOf(add.locator("[data-icon='plus']"))).width,
      ).toBeCloseTo(18, 0);
      await expect(add.locator("svg")).toHaveCount(0);
    });
  }

  function topBar(page: Page, words = english) {
    return page.locator("header").filter({
      has: page.getByRole("heading", { name: words.series_edit_details }),
    });
  }

  function fieldBox(page: Page, name: string) {
    return page
      .locator("[data-slot='outlined-field']")
      .filter({ has: page.getByRole("textbox", { name }) });
  }

  function noteUnder(group: Locator) {
    return group.locator("xpath=following-sibling::p[1]");
  }

  async function scrollToEnd(toggle: Locator) {
    await toggle.evaluate((row) => {
      let scroller = row.parentElement;
      while (
        scroller !== null &&
        !(
          scroller.scrollHeight > scroller.clientHeight &&
          getComputedStyle(scroller).overflowY === "auto"
        )
      ) {
        scroller = scroller.parentElement;
      }
      scroller?.scrollTo({ top: scroller.scrollHeight });
    });
  }

  function centreOf(box: { y: number; height: number }) {
    return box.y + box.height / 2;
  }

  test("centres Close, the title and Save in a 56px top app bar", async ({
    page,
  }) => {
    await open(page);
    const bar = await boxOf(topBar(page));

    expect(bar.height).toBe(BAR_HEIGHT);
    for (const part of [
      page.getByRole("button", { name: "Close" }),
      page.getByRole("heading", { name: "Edit details" }),
      page.getByRole("button", { name: "Save" }),
    ]) {
      expect(centreOf(await boxOf(part))).toBeCloseTo(BAR_HEIGHT / 2, 0);
    }
  });

  test("starts the title's words 8px after Close, as Material's small top app bar sets its title", async ({
    page,
  }) => {
    await open(page);

    const [close, title] = await Promise.all([
      boxOf(page.getByRole("button", { name: "Close" })),
      wordsOf(page.getByRole("heading", { name: "Edit details" })),
    ]);

    expect(title.x - (close.x + close.width)).toBeCloseTo(8, 0);
  });

  test("ends Save 12px from the screen's end", async ({ page }) => {
    await open(page);
    const save = await boxOf(page.getByRole("button", { name: "Save" }));

    expect(viewportOf(page).width - (save.x + save.width)).toBeCloseTo(12, 0);
  });

  test("starts the page 16px under the top app bar", async ({ page }) => {
    await open(page);
    const bar = await boxOf(topBar(page));
    const intro = await boxOf(
      page.getByText(
        "Your changes show only in Omnileaf; the files stay as they are.",
      ),
    );

    expect(intro.y - (bar.y + bar.height)).toBeCloseTo(PAGE_INSET, 0);
  });

  test("sets the page's intro as body medium, 14px tracked 0.25px", async ({
    page,
  }) => {
    await open(page);
    const intro = page.getByText(
      "Your changes show only in Omnileaf; the files stay as they are.",
    );

    await expect(intro).toHaveCSS("font-size", "14px");
    await expect(intro).toHaveCSS("letter-spacing", "0.25px");
  });

  test("sets the People and Tags labels as title small, tracked 0.1px", async ({
    page,
  }) => {
    await open(page);

    for (const name of ["People", "Tags"]) {
      const label = page.getByText(name, { exact: true }).first();
      await expect(label).toHaveCSS("font-weight", "500");
      await expect(label).toHaveCSS("letter-spacing", "0.1px");
    }
  });

  test("gives the top app bar its scrolled colour once the page scrolls", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await page.setViewportSize(SHORT_SCREEN);
    await open(page);

    await scrollToEnd(page.getByRole("switch", { name: "Mark as 18+" }));

    await expect(topBar(page)).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-top-bar-scrolled"),
    );
  });

  test("sets the title's undo inside its field's end, 40px and muted", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const field = await boxOf(fieldBox(page, "Title"));
    const undo = page.getByRole("button", { name: "Use the file’s title" });
    const box = await boxOf(undo);

    expect(box).toMatchObject({ width: 40, height: 40 });
    expect(field.x + field.width - (box.x + box.width)).toBeCloseTo(4, 0);
    expect(box.y - field.y).toBeCloseTo(8, 0);
    expect((await targetOf(undo)).height).toBe(48);
    await expect(undo).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
    expect((await boxOf(undo.locator("[data-icon]"))).width).toBeCloseTo(24, 0);
  });

  test("sets the title's Edited chip 8px above its field's end, 24px tall in muted text", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const field = await boxOf(fieldBox(page, "Title"));
    const chip = page.getByText("Edited", { exact: true }).first();
    const box = await boxOf(chip);

    expect(box.height).toBe(24);
    expect(field.x + field.width - (box.x + box.width)).toBeCloseTo(0, 0);
    expect(field.y - (box.y + box.height)).toBeCloseTo(8, 0);
    await expect(chip).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
  });

  test("sets each field's From the file line straight under its box", async ({
    page,
  }) => {
    await open(page);

    for (const name of ["Title", "Summary"]) {
      const field = await boxOf(fieldBox(page, name));
      const note = await boxOf(noteUnder(fieldBox(page, name)));

      expect(note.y - (field.y + field.height)).toBeCloseTo(0, 0);
    }
  });

  test("keeps the Edited chip's room above a field that is not edited", async ({
    page,
  }) => {
    await open(page);
    const intro = await boxOf(
      page.getByText(
        "Your changes show only in Omnileaf; the files stay as they are.",
      ),
    );
    const field = await boxOf(fieldBox(page, "Title"));

    expect(field.y - (intro.y + intro.height)).toBeCloseTo(
      PAGE_INSET + EDITED_ROOM,
      0,
    );
  });

  test("leaves 16px between the Tags line and the Edited chip's room above the Summary field", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const tagsNote = await boxOf(
      noteUnder(page.getByRole("group", { name: "Tags" })),
    );
    const summary = await boxOf(fieldBox(page, "Summary"));

    expect(summary.y - (tagsNote.y + tagsNote.height)).toBeCloseTo(
      PAGE_INSET + EDITED_ROOM,
      0,
    );
  });

  test("starts People's chips 64px under the title's line, under a 48px heading row", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const titleNote = await boxOf(noteUnder(fieldBox(page, "Title")));
    const chips = await boxOf(page.getByRole("group", { name: "People" }));

    expect(chips.y - (titleNote.y + titleNote.height)).toBeCloseTo(64, 0);
  });

  test("sets the Tags undo as a 40px muted button at the page's end", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const undo = page.getByRole("button", { name: "Use the file’s tags" });
    const box = await boxOf(undo);

    expect(box).toMatchObject({ width: 40, height: 40 });
    expect(viewportOf(page).width - (box.x + box.width)).toBeCloseTo(
      PAGE_INSET,
      0,
    );
    await expect(undo).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
  });

  test("sets People's and Tags' From the file lines at the page's inset", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);

    for (const name of ["People", "Tags"]) {
      const note = noteUnder(page.getByRole("group", { name }));

      await expect(note).toHaveCSS("padding-left", "0px");
      expect((await boxOf(note)).x).toBeCloseTo(PAGE_INSET, 0);
    }
  });

  test("keeps room for four lines in the Summary field, 16px from its edges", async ({
    page,
  }) => {
    await open(page);
    const summary = page.getByRole("textbox", { name: "Summary" });

    const field = await boxOf(fieldBox(page, "Summary"));
    const wordsInset = await summary.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).paddingTop),
    );

    expect(field.height).toBe(128);
    expect((await boxOf(summary)).y + wordsInset - field.y).toBe(16);
  });

  test("leaves 16px between Summary's line and Mark as 18+", async ({
    page,
  }) => {
    await open(page);
    const note = await boxOf(noteUnder(fieldBox(page, "Summary")));
    const row = await boxOf(page.getByRole("switch", { name: "Mark as 18+" }));

    expect(row.y - (note.y + note.height)).toBeCloseTo(PAGE_INSET, 0);
  });

  test("leaves room under Mark as 18+ for the snackbar at the end of the page", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);

    const snackbar = await undoTitle(page, english);
    await scrollToEnd(page.getByRole("switch", { name: "Mark as 18+" }));

    const row = await boxOf(page.getByRole("switch", { name: "Mark as 18+" }));
    expect(row.y + row.height).toBeLessThanOrEqual((await boxOf(snackbar)).y);
  });

  async function showWrappedUndo(page: Page): Promise<Locator> {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.language", "en-XA");
    });
    await open(page, pseudo);
    return undoTitle(page, pseudo);
  }

  async function undoTitle(
    page: Page,
    words: typeof english,
  ): Promise<Locator> {
    await page
      .getByRole("button", { name: words.edit_details_use_file_title })
      .click();
    const snackbar = page.locator("[data-sonner-toast]").filter({
      hasText: words.edit_details_title_back,
    });
    await expect(snackbar).toHaveAttribute("data-mounted", "true");
    await settle(snackbar);
    return snackbar;
  }

  test("keeps the whole final switch above a wrapped Undo snackbar at 200% localized text", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    const snackbar = await showWrappedUndo(page);
    const toggle = page.getByRole("switch", {
      name: pseudo.edit_details_mark_adult,
    });

    await scrollToEnd(toggle);

    const notice = await boxOf(snackbar);
    const row = await boxOf(toggle);
    expect(notice.height).toBeGreaterThan(80);
    expect(row.y).toBeGreaterThanOrEqual(
      (await boxOf(topBar(page, pseudo))).height,
    );
    expect(row.y + row.height).toBeLessThanOrEqual(notice.y);
  });

  test("keeps the final switch and Undo reachable when both cannot fit together", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await page.setViewportSize(NARROW_SCREEN);
    const snackbar = await showWrappedUndo(page);
    const toggle = page.getByRole("switch", {
      name: pseudo.edit_details_mark_adult,
    });
    const thumb = toggle.locator("[data-switch-thumb]");

    await scrollToEnd(toggle);
    await toggle.evaluate((row) => {
      row.scrollIntoView({ block: "start" });
    });
    await thumb.tap();
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await snackbar
      .getByRole("button", { name: pseudo.undo_action, exact: true })
      .tap();
    await expect(
      page.getByRole("textbox", { name: pseudo.edit_details_title }),
    ).toHaveValue(EDITED.title.edited);
  });

  test("ends with the usual page inset when there is no snackbar", async ({
    page,
  }) => {
    await page.setViewportSize(SHORT_SCREEN);
    await open(page);
    const toggle = page.getByRole("switch", { name: "Mark as 18+" });

    await scrollToEnd(toggle);

    const row = await boxOf(toggle);
    expect(viewportOf(page).height - (row.y + row.height)).toBeCloseTo(
      PAGE_INSET,
      0,
    );
  });

  test("keeps an emptied title focused, outlined 2px in the accent with an accent label", async ({
    page,
    detailEdits,
  }) => {
    detailEdits.details = EDITED;
    await open(page);
    const title = page.getByRole("textbox", { name: "Title" });
    const accent = await tokenColour(page, "--color-accent");

    await title.fill("");

    await expect(title).toBeFocused();
    await expect(page.locator("label", { hasText: /^Title$/ })).toHaveCSS(
      "color",
      accent,
    );
    const box = fieldBox(page, "Title");
    await expect(box).toHaveCSS("border-top-color", accent);
    expect(
      await box.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain(`${accent} 0px 0px 0px 1px inset`);
  });
});
