import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  selectByLongPress,
  settle,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { BackSwipes, started } from "./back-swipe.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(9);
const BAR_ACTIONS = ["Categories and tags", "Mark as read", "Delete"] as const;
const backSwipes = new BackSwipes();
let removed: string[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesLabels: () => ({
      keepsLabels: true,
      categories: [],
      tags: [],
      suggestedTags: [],
    }),
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    watchBackSwipes: backSwipes.watch,
    removeFromLibrary: (targets) => {
      removed = targets.flatMap((target) =>
        target.kind === "series" ? [target.id] : [],
      );
      return { removedSeries: targets.length, removedBooks: 0, files: [] };
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  removed = [];
});

function seriesList(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

async function startSelecting(page: Page): Promise<void> {
  await page.goto("/");
  await expect(seriesList(page).getByRole("listitem")).toHaveCount(
    LIBRARY.length,
  );

  await selectByLongPress(page, seriesList(page).getByRole("listitem").nth(1));

  await expect(page.getByText("1 selected").first()).toBeVisible();
}

test.describe(
  "selecting series on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material top bar");
    });

    test("takes the navigation bar's place with Categories and tags, Mark as read and Delete while choosing", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        LIBRARY.length,
      );
      const nav = page.getByRole("navigation", { name: "Main" });
      const navBox = await boxOf(nav);

      await startSelecting(page);

      await expect(nav).toBeHidden();
      const bar = page.getByRole("group", { name: "Selected series" });
      await settle(bar);
      const barBox = await boxOf(bar);
      expect(barBox.height).toBeCloseTo(navBox.height, 0);
      expect(barBox.y + barBox.height).toBeCloseTo(viewportOf(page).height, 0);
      for (const name of BAR_ACTIONS) {
        await expect(
          bar.getByRole("button", { name, exact: true }),
        ).toBeVisible();
      }
    });

    test("swaps the navigation bar for the action bar as soon as choosing starts, before anything is picked", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        LIBRARY.length,
      );

      await page.getByRole("button", { name: "More for the library" }).click();
      await page.getByRole("menuitem", { name: "Select series" }).click();

      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      const bar = page.getByRole("group", { name: "Selected series" });
      for (const name of BAR_ACTIONS) {
        const action = bar.getByRole("button", { name, exact: true });
        await expect(action).toBeVisible();
        await expect(action).toBeDisabled();
      }
    });

    test("enables the action bar buttons once a series is chosen", async ({
      page,
    }) => {
      await startSelecting(page);

      const bar = page.getByRole("group", { name: "Selected series" });
      for (const name of BAR_ACTIONS) {
        await expect(
          bar.getByRole("button", { name, exact: true }),
        ).toBeEnabled();
      }
    });

    test("lists Categories and tags, Mark as read and Delete in that order, with no More", async ({
      page,
    }) => {
      await startSelecting(page);
      const buttons = page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button");

      await expect(buttons).toHaveCount(BAR_ACTIONS.length);
      for (const [index, name] of BAR_ACTIONS.entries()) {
        await expect(buttons.nth(index)).toHaveAccessibleName(name);
      }
      await expect(
        page
          .getByRole("group", { name: "Selected series" })
          .getByRole("button", { name: "More" }),
      ).toHaveCount(0);
    });

    test("opens the Categories and tags sheet from its one button", async ({
      page,
    }) => {
      await startSelecting(page);

      await page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button", { name: "Categories and tags", exact: true })
        .click();

      await expect(
        page.getByRole("dialog", { name: "Categories and tags" }),
      ).toBeVisible();
    });

    test("draws Delete's icon in the destructive colour and the others in the bar's own", async ({
      page,
    }) => {
      await startSelecting(page);
      const bar = page.getByRole("group", { name: "Selected series" });
      const colourOf = (name: string) =>
        bar
          .getByRole("button", { name, exact: true })
          .evaluate((button) => getComputedStyle(button).color);

      expect(await colourOf("Delete")).toBe(
        await tokenColour(page, "--color-native-on-button-destructive"),
      );
      expect(await colourOf("Mark as read")).not.toBe(await colourOf("Delete"));
    });

    test("asks before Delete in the bar removes anything, then removes the chosen series", async ({
      page,
    }) => {
      await startSelecting(page);
      const bar = page.getByRole("group", { name: "Selected series" });

      await bar.getByRole("button", { name: "Delete", exact: true }).click();
      const dialog = page.getByRole("alertdialog", {
        name: "Remove from your library?",
      });
      await expect(dialog).toBeVisible();
      await expect(seriesList(page).getByRole("listitem")).toHaveCount(
        LIBRARY.length,
      );
      await dialog.getByRole("button", { name: "Remove" }).click();

      await expect(dialog).toBeHidden();
      expect(removed).toEqual([LIBRARY[1]?.id]);
    });

    test("has no accessibility violations with the bar showing", async ({
      page,
    }) => {
      await startSelecting(page);
      await expect(
        page.getByRole("group", { name: "Selected series" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("shows the bar's actions as 48px icons without words under them", async ({
      page,
    }) => {
      await startSelecting(page);
      const buttons = page
        .getByRole("group", { name: "Selected series" })
        .getByRole("button");

      await expect(buttons).toHaveText(BAR_ACTIONS.map(() => ""));
      for (const button of await buttons.all()) {
        const laidOut = await button.evaluate((element: HTMLElement) => [
          element.offsetWidth,
          element.offsetHeight,
        ]);
        expect(laidOut).toEqual([48, 48]);
      }
    });

    for (const name of ["Categories and tags", "Delete"]) {
      test(`names ${name} in a tooltip when it is held, without acting on the lift`, async ({
        page,
      }) => {
        await startSelecting(page);
        const action = page
          .getByRole("group", { name: "Selected series" })
          .getByRole("button", { name, exact: true });
        const touch = { pointerType: "touch", pointerId: 5, isPrimary: true };

        await action.dispatchEvent("pointerdown", touch);
        await expect(page.locator("[data-tooltip-content]")).toHaveText(name);
        await action.dispatchEvent("pointerup", touch);
        await action.dispatchEvent("click", { detail: 1 });

        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        await expect(page.getByRole("menu")).toHaveCount(0);
      });
    }

    test("draws no check boxes on the covers while choosing", async ({
      page,
    }) => {
      await startSelecting(page);

      await expect(
        seriesList(page).locator('[data-slot="selection-mark"]'),
      ).toHaveCount(0);
    });

    test("sets the count at title large, 22px on a 28px line in regular weight", async ({
      page,
    }) => {
      await startSelecting(page);
      const count = page.getByText("1 selected").first();

      await expect(count).toHaveCSS("font-size", "22px");
      await expect(count).toHaveCSS("line-height", "28px");
      await expect(count).toHaveCSS("font-weight", "400");
    });
  },
);

test.describe(
  "the selection bars after a back gesture on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's back gesture");
    });

    test("run edge to edge again once a back gesture has closed the Categories sheet", async ({
      page,
    }) => {
      await startSelecting(page);
      const actions = page.getByRole("group", { name: "Selected series" });
      await actions
        .getByRole("button", { name: "Categories and tags", exact: true })
        .click();
      const sheet = page.getByRole("dialog", { name: "Categories and tags" });
      await expect(sheet).toBeVisible();
      await backSwipes.send(started(), {
        kind: "moved",
        progress: 0.4,
      });

      await page.goBack();

      await expect(sheet).toBeHidden();
      await expect(page.getByRole("main")).toHaveCSS("transform", "none");
      const screen = viewportOf(page);
      const top = await boxOf(
        page.locator("[data-page-toolbar]").filter({
          has: page.getByRole("button", { name: "Cancel selecting" }),
        }),
      );
      const bottom = await boxOf(actions);
      expect([top.x, top.width, top.y]).toEqual([0, screen.width, 0]);
      expect([bottom.x, bottom.width, bottom.y + bottom.height]).toEqual([
        0,
        screen.width,
        screen.height,
      ]);
    });
  },
);
