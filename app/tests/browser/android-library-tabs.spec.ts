import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { LibraryTab } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  openFakeApp,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import {
  heldAnimations,
  holdScriptedAnimations,
  slowMoves,
} from "./held-animations.ts";
import { devToolsFinger } from "./touch-finger.ts";

const CATEGORIES = [
  { id: "reading", name: "Reading" },
  { id: "manga", name: "Manga" },
] satisfies Awaited<ReturnType<FakeBackend["libraryCategories"]>>;
const DRAG_STEPS = 8;
const ONE_LINE_ROW = 56;
const MATERIAL_LEVEL_FOUR =
  "rgba(0, 0, 0, 0.3) 0px 2px 3px 0px, rgba(0, 0, 0, 0.15) 0px 6px 10px 4px";
const PART_OF_A_ROW = 20;
const INSIDE_THE_ROW = 2;
const SHORT_OF_HALF = 3;
const LIFT_SCALE = 1.02;
const INSIDE_TAP_EDGE = 0.5;
const DRAG_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
] as const;
const TAP_TARGETS = [
  { name: "default tap targets", width: 48, textScale: 1, isLarger: false },
  {
    name: "larger tap targets and text",
    width: 56,
    textScale: LARGEST_TEXT_SCALE,
    isLarger: true,
  },
] as const;
const FULL_TAP_TARGET = { left: true, right: true };
const RESTING_INSETS = { handle: 4, name: 52, more: 12 };
const TABS: readonly LibraryTab[] = [
  { id: { kind: "all" }, isHidden: false },
  { id: { kind: "newChapters" }, isHidden: true },
];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryCategories: () => [...CATEGORIES],
    categorySeriesCount: () => 6,
    libraryTabs: () => [...TABS],
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
  },
});

function tabList(page: Page): Locator {
  return page.getByRole("list", { name: "Library tabs" });
}

function rowOf(page: Page, name: string): Locator {
  return tabList(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function hitsAtTapEdges(button: Locator, width: number) {
  return button.evaluate(
    (element, reach) => {
      const bounds = element.getBoundingClientRect();
      const centreX = bounds.left + bounds.width / 2;
      const centreY = bounds.top + bounds.height / 2;
      return {
        left: element.contains(
          document.elementFromPoint(centreX - reach, centreY),
        ),
        right: element.contains(
          document.elementFromPoint(centreX + reach, centreY),
        ),
      };
    },
    (width * LIFT_SCALE) / 2 - INSIDE_TAP_EDGE,
  );
}

test.describe("Library tabs on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("lists the tabs flat, no card and no rules between rows", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const list = tabList(page);
    const row = rowOf(page, "Reading");

    await expect(list).toHaveCSS("border-top-width", "0px");
    await expect(list).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(row).toHaveCSS("border-top-width", "0px");
  });

  test("sets each row at 72px with a 16px name over a 14px line, the handle and More as 40px buttons", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const row = rowOf(page, "Reading");
    const name = row.getByText("Reading", { exact: true });
    const detail = row.getByText("Category · 6 series");
    const handle = row.getByRole("button", { name: /^Move Reading/ });
    const more = row.getByRole("button", { name: "More for Reading" });

    expect((await boxOf(row)).height).toBeGreaterThanOrEqual(72);
    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("line-height", "24px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(detail).toHaveCSS("font-size", "14px");
    await expect(detail).toHaveCSS("line-height", "20px");
    expect(await boxOf(handle)).toMatchObject({ width: 40, height: 40 });
    expect(await boxOf(more)).toMatchObject({ width: 40, height: 40 });
    expect((await boxOf(handle)).x - (await boxOf(row)).x).toBeCloseTo(4, 0);
  });

  for (const viewport of DRAG_VIEWPORTS) {
    test(`sets a resting row's handle, name and More where the designs draw them at ${String(viewport.width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto("/settings/library/tabs");
      const row = rowOf(page, "Reading");
      const rowBox = await boxOf(row);
      const handle = await boxOf(
        row.getByRole("button", { name: /^Move Reading/ }),
      );
      const name = await boxOf(row.getByText("Reading", { exact: true }));
      const more = await boxOf(
        row.getByRole("button", { name: "More for Reading" }),
      );

      expect({
        handle: Math.round(handle.x - rowBox.x),
        name: Math.round(name.x - rowBox.x),
        more: Math.round(rowBox.x + rowBox.width - (more.x + more.width)),
      }).toEqual(RESTING_INSETS);
    });
  }

  test("shows More as three dots one above the other", async ({ page }) => {
    await page.goto("/settings/library/tabs");
    const more = rowOf(page, "Reading").getByRole("button", {
      name: "More for Reading",
    });

    await expect(more.locator("[data-icon=ellipsis]")).toBeVisible();
    await expect(more.locator("svg")).toHaveCount(0);
  });

  test("sets New category as a full-width one-line 56px row after the tabs, its plus 16px in and its words 60px in, both in the accent", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const add = page.getByRole("button", { name: "New category" });
    const lastRow = tabList(page).getByRole("listitem").last();
    const plus = add.locator("[data-icon=plus]");
    const words = add.getByText("New category");
    const accent = await tokenColour(page, "--native-color-on-button-plain");

    const addBox = await boxOf(add);
    const rowBox = await boxOf(lastRow);
    const plusBox = await boxOf(plus);
    const wordsBox = await boxOf(words);

    expect(addBox.x).toBe(rowBox.x);
    expect(addBox.width).toBe(rowBox.width);
    expect(addBox.height).toBe(ONE_LINE_ROW);
    expect(addBox.y).toBeCloseTo(rowBox.y + rowBox.height, 0);
    expect(plusBox.x - addBox.x).toBeCloseTo(16, 0);
    expect(wordsBox.x - addBox.x).toBeCloseTo(60, 0);
    await expect(plus).toHaveCSS("color", accent);
    await expect(words).toHaveCSS("color", accent);
    await expect(add).toHaveCSS("border-top-width", "0px");
    await expect(add).toHaveCSS("border-radius", "0px");
    await expect(add.getByText("New category")).toHaveCSS("font-size", "16px");
  });

  test("sets the Hidden badge without a border and the note at 14px", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const badge = rowOf(page, "New chapters").getByText("Hidden", {
      exact: true,
    });
    const note = page
      .locator("p")
      .filter({ hasText: "Drag to reorder. Hiding a tab" });

    await expect(badge).toHaveCSS("border-top-width", "0px");
    await expect(badge).toHaveCSS("border-top-left-radius", "8px");
    expect((await boxOf(badge)).height).toBe(24);
    await expect(note).toHaveCSS("font-size", "14px");
    await expect(note).toHaveCSS("line-height", "20px");
    await expect(note).toHaveCSS("padding-left", "16px");
  });

  test("sets where the library opens as a two-line row that opens a choice dialog", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const row = page.getByRole("button", { name: /^The library opens on/ });

    await expect(row).toContainText("The tab used last");
    await expect(row).toHaveAttribute("aria-haspopup", "dialog");
    await row.click();
    const dialog = page.getByRole("dialog", { name: "The library opens on" });
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await dialog.getByRole("radio", { name: "Reading" }).click();

    await expect(dialog).toBeHidden();
    await expect(row).toContainText("Reading");
  });

  test("lifts and scales the dragged row without making the page scroll sideways", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    const row = rowOf(page, "Reading");
    const handle = row.getByRole("button", { name: /^Move Reading/ });
    const box = await boxOf(handle);
    const resting = await boxOf(row);

    const finger = await devToolsFinger(
      page,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      { steps: DRAG_STEPS },
    );
    await finger.to(0, PART_OF_A_ROW);

    await expect(row).toHaveCSS("translate", "0px -6px");
    expect(
      await row.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toMatch(new RegExp(`${RegExp.escape(MATERIAL_LEVEL_FOUR)}$`, "u"));
    await expect(row).toHaveCSS("scale", String(LIFT_SCALE));
    const lifted = await boxOf(row);
    expect(lifted.width / resting.width).toBeCloseTo(LIFT_SCALE, 3);
    expect(lifted.height / resting.height).toBeCloseTo(LIFT_SCALE, 3);
    expect(
      await page.locator("main").evaluate((main) => main.scrollWidth),
    ).toBe(await page.locator("main").evaluate((main) => main.clientWidth));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(await page.evaluate(() => document.documentElement.clientWidth));
    await expect(row).toHaveCSS("border-top-left-radius", "12px");
    await expect(row).toHaveCSS(
      "background-color",
      await tokenColour(page, "--color-android-container-low"),
    );
    expect(await accessibilityViolations(page)).toEqual([]);
    await finger.release();
    await expect(row).toHaveCSS("translate", "none");
    await expect(row).toHaveCSS("scale", "none");
  });

  test("settles a dropped row from where it was lifted to where it rests, with no jump at either end", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    await slowMoves(page);
    const row = rowOf(page, "Reading");
    const box = await boxOf(row.getByRole("button", { name: /^Move Reading/ }));
    const x = box.x + box.width / 2;

    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, box.y + box.height / 2 + PART_OF_A_ROW, {
      steps: DRAG_STEPS,
    });
    const lifted = await boxOf(row);
    await page.mouse.up();
    const ends = await row.evaluate((element) => {
      const settles = element.getAnimations();
      for (const settle of settles) {
        settle.pause();
        settle.currentTime = 0;
      }
      const { y: start, width: startWidth } = element.getBoundingClientRect();
      const main = element.closest("main");
      const sidewaysScroll =
        main === null ? undefined : main.scrollWidth - main.clientWidth;
      for (const settle of settles) {
        settle.finish();
      }
      const { y: end, width: endWidth } = element.getBoundingClientRect();
      return { start, startWidth, end, endWidth, sidewaysScroll };
    });
    await expect(row).toHaveCSS("box-shadow", "none");
    const rest = await boxOf(row);

    expect(ends.start).toBeCloseTo(lifted.y, 0);
    expect(ends.startWidth).toBeCloseTo(lifted.width, 0);
    expect(ends.sidewaysScroll).toBe(0);
    expect(ends.end).toBeCloseTo(rest.y, 0);
    expect(ends.endWidth).toBeCloseTo(rest.width, 0);
  });

  for (const viewport of DRAG_VIEWPORTS) {
    for (const target of TAP_TARGETS) {
      test(`keeps the full tap targets while lifting and settling at ${String(viewport.width)}px with ${target.name}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await setTextScale(page, target.textScale);
        if (target.isLarger) {
          await page.addInitScript(() => {
            localStorage.setItem("omnileaf.largerTapTargets", "on");
          });
        }
        await page.goto("/settings/library/tabs");
        await slowMoves(page);
        const row = rowOf(page, "Reading");
        await expect(row).toHaveCSS(
          "--native-spacing-target",
          `${String(target.width)}px`,
        );
        const handle = row.getByRole("button", { name: /^Move Reading/ });
        const more = row.getByRole("button", { name: "More for Reading" });
        const box = await boxOf(handle);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + PART_OF_A_ROW);
        await expect(row).toHaveCSS("scale", String(LIFT_SCALE));
        const lifted = {
          handle: await hitsAtTapEdges(handle, target.width),
          more: await hitsAtTapEdges(more, target.width),
        };

        await page.mouse.up();
        await row.evaluate((element) => {
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = 0;
          }
        });
        await expect(row).toHaveCSS("scale", String(LIFT_SCALE));
        const settling = {
          handle: await hitsAtTapEdges(handle, target.width),
          more: await hitsAtTapEdges(more, target.width),
        };

        expect({ lifted, settling }).toEqual({
          lifted: { handle: FULL_TAP_TARGET, more: FULL_TAP_TARGET },
          settling: { handle: FULL_TAP_TARGET, more: FULL_TAP_TARGET },
        });
      });
    }
  }

  test("measures a new drag from the row's resting place while the last drop still settles", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await page.goto("/settings/library/tabs");
    await slowMoves(page);
    const row = rowOf(page, "Reading");
    const handle = row.getByRole("button", { name: /^Move Reading/ });
    const manga = await boxOf(rowOf(page, "Manga"));
    const start = await boxOf(handle);
    const x = start.x + start.width / 2;

    await page.mouse.move(x, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, manga.y + manga.height - INSIDE_THE_ROW, {
      steps: DRAG_STEPS,
    });
    await page.mouse.up();
    await expect.poll(async () => (await heldAnimations(page)).length).toBe(1);
    const settling = await boxOf(handle);
    const y = settling.y + settling.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - (manga.height / 2 - SHORT_OF_HALF), {
      steps: DRAG_STEPS,
    });
    await page.mouse.up();

    await expect(tabList(page).getByRole("listitem")).toHaveText([
      /All/,
      /New chapters/,
      /Manga/,
      /Reading/,
    ]);
  });
  test("ends a category's menu with Rename and Delete, without the desktop's ellipsis", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");

    await rowOf(page, "Manga")
      .getByRole("button", { name: "More for Manga" })
      .click();

    await expect(page.getByRole("menuitem")).toHaveText([
      "Move up",
      "Move down",
      "Hide this tab",
      "Rename",
      "Delete",
    ]);
  });

  async function openRename(page: Page): Promise<Locator> {
    await page.goto("/settings/library/tabs");
    await rowOf(page, "Manga")
      .getByRole("button", { name: "More for Manga" })
      .click();
    await page.getByRole("menuitem", { name: /^Rename/ }).click();
    const dialog = page.getByRole("dialog", { name: "Rename category" });
    await settle(dialog);
    return dialog;
  }

  test("renames in a Material dialog with an outlined Name field", async ({
    page,
  }) => {
    const dialog = await openRename(page);

    await expect(dialog).toHaveCSS("border-top-left-radius", "28px");
    await expect(
      dialog.locator("[data-slot=outlined-field]").getByRole("textbox", {
        name: "Name",
      }),
    ).toHaveValue("Manga");
  });

  test("keeps the focused outline and label in danger when a category name clashes", async ({
    page,
  }) => {
    const dialog = await openRename(page);
    const input = dialog.getByRole("textbox", { name: "Name" });
    const field = dialog.locator("[data-slot=outlined-field]");
    const danger = await tokenColour(page, "--color-danger");

    await input.fill("Reading");

    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription(
      "Reading is already a category.",
    );
    await expect(field).toHaveCSS("border-top-color", danger);
    expect(
      await field.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain(`${danger} 0px 0px 0px 1px inset`);
    await expect(field.locator("label")).toHaveCSS("color", danger);
  });

  test("sets a clashing name's reason under the field as its supporting text, 16px in and 24px over the actions", async ({
    page,
  }) => {
    const dialog = await openRename(page);
    await dialog.getByRole("textbox", { name: "Name" }).fill("Reading");
    const reason = dialog.getByText("Reading is already a category.", {
      exact: true,
    });
    await expect(reason).toBeVisible();
    const field = await boxOf(dialog.locator("[data-slot=outlined-field]"));
    const words = await reason.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      const line = element.getBoundingClientRect();
      const { paddingTop, paddingBottom } = getComputedStyle(element);
      return {
        x: box.x,
        top: line.top + Number.parseFloat(paddingTop),
        bottom: line.bottom - Number.parseFloat(paddingBottom),
      };
    });
    const cancel = await boxOf(dialog.getByRole("button", { name: "Cancel" }));

    expect({
      inset: words.x - field.x,
      underField: words.top - (field.y + field.height),
      overActions: cancel.y - words.bottom,
    }).toEqual({ inset: 16, underField: 4, overActions: 24 });
    await expect(reason).toHaveCSS("font-size", "12px");
    await expect(reason).toHaveCSS("line-height", "16px");
    await expect(reason).toHaveCSS("letter-spacing", "0.4px");
  });

  test("fits the Rename field between the dialog's insets on a 320px phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const dialog = await openRename(page);

    const panel = await boxOf(dialog);
    const field = await boxOf(dialog.locator("[data-slot=outlined-field]"));
    expect(field.x).toBe(panel.x + 24);
    expect(field.x + field.width).toBe(panel.x + panel.width - 24);
    expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
  });

  test("sizes the Rename dialog around a 240px field on a 390px phone", async ({
    page,
  }) => {
    const dialog = await openRename(page);

    const panel = await boxOf(dialog);
    const field = await boxOf(dialog.locator("[data-slot=outlined-field]"));
    expect([panel.width, field.width]).toEqual([288, 240]);
  });

  test("keeps the Rename dialog inside a 320px phone at the largest text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const dialog = await openRename(page);

    const panel = await boxOf(dialog);
    expect(panel.x).toBeGreaterThanOrEqual(24);
    expect(panel.x + panel.width).toBeLessThanOrEqual(320 - 24);
    expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
  });

  test("can scroll to and tap Cancel after a name clash on a short phone", async ({
    backend,
    context,
  }) => {
    let renameRequests = 0;
    const page = await openFakeApp(context, {
      ...backend,
      appInfo: () => fakeAppInfo("android"),
      renameLibraryCategoryUndoable: () => {
        renameRequests += 1;
        return { kind: "renamed", undo: 1 };
      },
    });
    const screen = { width: 320, height: 450 };
    const originalName = "Manga";
    const takenName = "Reading";
    await page.setViewportSize(screen);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.goto("/settings/library/tabs");
    const more = page.getByRole("button", {
      name: pseudo.library_tabs_more.replace("{tab}", originalName),
    });
    await more.tap();
    await page
      .getByRole("menuitem", { name: pseudo.library_tabs_rename, exact: true })
      .tap();
    const dialog = page.getByRole("dialog", {
      name: pseudo.library_tabs_rename_title,
    });
    const input = dialog.getByRole("textbox", {
      name: pseudo.library_tabs_category_name,
    });
    const cancel = dialog.getByRole("button", { name: pseudo.library_cancel });
    const rename = dialog.getByRole("button", {
      name: pseudo.library_tabs_rename,
      exact: true,
    });

    await input.fill(takenName);
    await expect(input).toHaveAccessibleDescription(
      pseudo.library_tabs_name_taken.replace("{name}", takenName),
    );
    await expect(rename).toHaveAttribute("aria-disabled", "true");
    await settle(dialog);
    const field = await boxOf(input);
    await page.mouse.move(
      field.x + field.width / 2,
      field.y + field.height / 2,
    );
    await page.mouse.wheel(0, screen.height);

    await expect(cancel).toBeInViewport({ ratio: 1 });
    await cancel.tap();
    await expect(dialog).toBeHidden();
    const tabs = page.getByRole("list", { name: pseudo.library_tabs_title });
    await expect(tabs.getByText(originalName, { exact: true })).toBeVisible();
    await expect(tabs.getByText(takenName, { exact: true })).toHaveCount(1);
    expect(renameRequests).toBe(0);
  });

  test("draws the outlined field and text buttons on an Android tablet as on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const dialog = await openRename(page);
    const field = dialog.locator("[data-slot=outlined-field]");
    const label = field.locator("label");
    const input = dialog.getByRole("textbox", { name: "Name" });

    await input.focus();

    await expect(field).toHaveCSS(
      "border-top-color",
      await tokenColour(page, "--color-accent"),
    );
    await expect(field).toHaveCSS("box-shadow", /inset/u);
    await expect(label).toHaveCSS(
      "color",
      await tokenColour(page, "--color-accent"),
    );
    await expect(input).toHaveCSS("letter-spacing", "0.5px");
    await expect(dialog).toHaveCSS("border-top-left-radius", "28px");
    const rename = dialog.getByRole("button", { name: "Rename" });
    await expect(rename).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(rename).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
  });

  test("asks before deleting in the icon dialog, the bin above a centred title", async ({
    page,
  }) => {
    await page.goto("/settings/library/tabs");
    await rowOf(page, "Manga")
      .getByRole("button", { name: "More for Manga" })
      .click();

    await page.getByRole("menuitem", { name: "Delete" }).click();

    const ask = page.getByRole("alertdialog", { name: "Delete Manga?" });
    const title = ask.getByRole("heading", { name: "Delete Manga?" });
    const icon = await boxOf(ask.locator("svg, [data-icon]").first());
    await expect(title).toHaveCSS("text-align", "center");
    expect(icon.y + icon.height).toBeLessThan((await boxOf(title)).y);
    await expect(ask).toContainText("Its 6 series stay in your library.");
  });
});
