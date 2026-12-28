import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LONG_PRESS_MS = 600;
const AWAY_COUNT = 2;
const CONNECTED = sampleSeries(4, AWAY_COUNT + 1);
const AWAY = sampleSeries(AWAY_COUNT).map((series) => ({
  ...series,
  bookCount: 4,
  unreadCount: 3,
  isConnected: false,
}));
const DISMISS_SIZE = 40;
const DISMISS_INSET = 4;
const TITLE_LINE = 20;
const WORDS_GAP = 4;
const TEXT_WIDTH = 254;
const TEXT_START = 56;
const FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";

let missing: MissingFolder[] = [];
let asked: string[] = [];
let connected = CONNECTED;

function listed() {
  return missing.some((one) => one.isShownAnyway)
    ? [...connected.slice(0, 1), ...AWAY, ...connected.slice(1)]
    : connected;
}

function comicsGone(): MissingFolder {
  return {
    folder: {
      id: FOLDER_ID,
      kind: "linked",
      name: "Comics",
      location: "/media/Comics",
      isAvailable: false,
    },
    problem: { kind: "missing" },
    hiddenSeries: 41,
    isShownAnyway: false,
  } as MissingFolder;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(listed),
    librarySeriesCount: () => listed().length,
    missingLibraryFolders: () => missing,
    libraryHiddenSeriesCount: () =>
      missing.some((one) => !one.isShownAnyway) ? 41 : 0,
    showMissingLibraryFolder: (id, isShown) => {
      asked.push(`show ${id} ${String(isShown)}`);
      missing = missing.map((one) => ({ ...one, isShownAnyway: isShown }));
      return null;
    },
    libraryFolderBookCount: () => 41,
    relocateLibraryFolder: () => {
      missing = [];
      return null;
    },
  },
});

test.beforeEach(() => {
  missing = [comicsGone()];
  asked = [];
  connected = CONNECTED;
});

async function changeTheLibrary(
  page: Page,
  found: MissingFolder[],
): Promise<void> {
  missing = found;
  await emitFakeEvent(page, "library-changed");
}

test.describe(
  "a missing folder on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's inline card");
    });

    test("sits at the top of the library as a card, not over the covers", async ({
      page,
    }) => {
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Comics isn’t there",
      });
      const covers = page.getByRole("list", { name: "Series" });

      await expect(card).toContainText(
        "41 series are hidden until it’s back. Your reading progress is safe.",
      );
      expect(
        (await boxOf(card)).y + (await boxOf(card)).height,
      ).toBeLessThanOrEqual((await boxOf(covers)).y);
      await expect(card.locator("[data-slot=alert]")).toHaveCSS(
        "border-top-left-radius",
        "12px",
      );
    });

    test("draws the card in the warning colour with a 24px icon and a 40px dismiss", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Comics isn’t there",
      });
      const alert = card.locator("[data-slot=alert]");
      const icon = alert.locator('[data-icon="triangle-alert"]');
      const dismiss = card.getByRole("button", { name: "Dismiss" });

      await expect(alert).toHaveCSS(
        "background-color",
        await tokenColour(page, "--warning-soft"),
      );
      await expect(alert).toHaveCSS("padding", "16px");
      await expect(icon).toHaveCSS("width", "24px");
      await expect(icon).toHaveCSS("height", "24px");
      await expect(dismiss.locator('[data-icon="x"]')).toHaveCSS(
        "width",
        "24px",
      );
      const box = await boxOf(dismiss);
      expect([box.width, box.height]).toEqual([DISMISS_SIZE, DISMISS_SIZE]);
      const title = await boxOf(card.getByText("Comics isn’t there"));
      const cardBox = await boxOf(alert);
      expect(title.x - cardBox.x).toBe(TEXT_START);
    });

    test("aligns the dismiss target beside the title and keeps the full text column", async ({
      page,
    }) => {
      const comics = comicsGone();
      missing = [
        {
          ...comics,
          folder: { ...comics.folder, name: "Manga" },
          problem: { kind: "lostAccess" },
        },
      ];
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Omnileaf can’t open Manga",
      });
      const alert = card.locator("[data-slot=alert]");
      const title = alert.getByText("Omnileaf can’t open Manga");
      const body = alert.getByText(/^Android took away access to this folder/);
      const dismiss = alert.getByRole("button", { name: "Dismiss" });

      await expect(title).toHaveCSS("line-height", `${String(TITLE_LINE)}px`);
      const titleBox = await boxOf(title);
      const bodyBox = await boxOf(body);
      expect(titleBox.height).toBe(TITLE_LINE);
      expect(bodyBox.y - titleBox.y - titleBox.height).toBe(WORDS_GAP);
      await expect(dismiss).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );
      for (const text of [title, body]) {
        const contentWidth = await text.evaluate((node) => {
          const { paddingInlineStart, paddingInlineEnd } =
            getComputedStyle(node);
          return (
            node.clientWidth -
            Number.parseFloat(paddingInlineStart) -
            Number.parseFloat(paddingInlineEnd)
          );
        });
        expect(contentWidth).toBe(TEXT_WIDTH);
      }
      const alertBox = await boxOf(alert);
      const dismissBox = await boxOf(dismiss);
      expect(dismissBox.y - alertBox.y).toBe(DISMISS_INSET);
      expect(
        alertBox.x + alertBox.width - dismissBox.x - dismissBox.width,
      ).toBe(DISMISS_INSET);

      await page.touchscreen.tap(
        dismissBox.x - 2,
        dismissBox.y + dismissBox.height / 2,
      );
      await expect(card).toHaveCount(0);
    });

    test("wraps long names, body text and actions on a narrow phone at 200% text", async ({
      page,
    }) => {
      missing = [
        {
          ...comicsGone(),
          folder: {
            ...comicsGone().folder,
            name: "SampleComicsFromAFolderWithAnUnbrokenName",
          },
        },
      ];
      await page.setViewportSize({ width: 320, height: 620 });
      await page.goto("/");
      await page.addStyleTag({
        content: ":root { --text-scale: 2 !important; }",
      });

      const card = page.getByRole("status").filter({
        hasText: "SampleComicsFromAFolderWithAnUnbrokenName",
      });
      await expect(card.getByText(/^Its folder or drive/)).toBeVisible();
      const alert = card.locator("[data-slot=alert]");
      const alertBox = await boxOf(alert);
      const titleBox = await boxOf(alert.locator("[data-slot=alert-title]"));
      expect(titleBox.height).toBeGreaterThan(TITLE_LINE * 2);
      for (const name of ["Show them anyway", "Find the folder", "Dismiss"]) {
        const button = await boxOf(card.getByRole("button", { name }));
        expect(button.x).toBeGreaterThanOrEqual(alertBox.x);
        expect(button.x + button.width).toBeLessThanOrEqual(
          alertBox.x + alertBox.width,
        );
      }

      await card.getByRole("button", { name: "Show them anyway" }).click();
      await expect(
        card.getByRole("button", { name: "Hide them again" }),
      ).toBeVisible();
    });

    test("offers Show them anyway and Find the folder as text buttons, and a Dismiss", async ({
      page,
    }) => {
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Comics isn’t there",
      });

      for (const name of ["Show them anyway", "Find the folder"]) {
        const button = card.getByRole("button", { name });
        await expect(button).toBeVisible();
        await expect(button).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(button).toHaveCSS("border-top-width", "0px");
      }
      await expect(card.getByRole("button", { name: "Dismiss" })).toBeVisible();
      const show = await boxOf(
        card.getByRole("button", { name: "Show them anyway" }),
      );
      const find = await boxOf(
        card.getByRole("button", { name: "Find the folder" }),
      );
      expect(show.y).toBeCloseTo(find.y, 0);
      expect(find.x).toBeGreaterThan(show.x + show.width - 1);
    });

    test("says the series are shown but can't be opened once they are shown anyway, offering to hide them again", async ({
      page,
    }) => {
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Comics isn’t there",
      });

      await card.getByRole("button", { name: "Show them anyway" }).click();

      await expect(card).toContainText(
        "41 series from it are shown, but can’t be opened until it’s back.",
      );
      expect(asked).toEqual([`show ${FOLDER_ID} true`]);
      const find = await boxOf(
        card.getByRole("button", { name: "Find the folder" }),
      );
      const hide = await boxOf(
        card.getByRole("button", { name: "Hide them again" }),
      );
      expect(find.x).toBeLessThan(hide.x);
      await card.getByRole("button", { name: "Hide them again" }).click();
      await expect(card).toContainText("41 series are hidden until it’s back.");
      expect(asked).toEqual([
        `show ${FOLDER_ID} true`,
        `show ${FOLDER_ID} false`,
      ]);
    });

    test("stays gone for the rest of the visit once dismissed", async ({
      page,
    }) => {
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "Comics isn’t there",
      });

      await card.getByRole("button", { name: "Dismiss" }).click();

      await expect(card).toHaveCount(0);
    });

    test("still tells of the folder, on the library and in its top bar, when every series is in it", async ({
      page,
    }) => {
      connected = [];
      missing = [{ ...comicsGone(), problem: { kind: "driveDisconnected" } }];
      await page.goto("/");
      const card = page.getByRole("status").filter({
        hasText: "The drive with Comics isn’t connected",
      });

      await expect(card).toBeVisible();
      await expect(
        page.getByRole("button", { name: /needs? attention/i }),
      ).toBeVisible();
      await expect(page.getByText("Your library is empty")).toHaveCount(0);

      await card.getByRole("button", { name: "Show them anyway" }).click();
      expect(asked).toEqual([`show ${FOLDER_ID} true`]);
      await expect(card).toContainText(
        "41 series from it are shown, but can’t be opened until it’s back.",
      );
    });

    test("follows what became of the folder each time the library changes, and goes once it's there", async ({
      page,
    }) => {
      missing = [{ ...comicsGone(), problem: { kind: "driveDisconnected" } }];
      await page.goto("/");
      const card = page.getByRole("status").filter({ hasText: "Comics" });
      await expect(card).toContainText("The drive with Comics isn’t connected");
      await expect(card).toContainText(
        "Connect it to see its 41 series again. Your reading progress is safe.",
      );
      await expect(
        card.getByRole("button", { name: "Show them anyway" }),
      ).toBeVisible();

      await changeTheLibrary(page, [
        { ...comicsGone(), problem: { kind: "lostAccess" } },
      ]);
      await expect(card).toContainText("Omnileaf can’t open Comics");
      await expect(
        card.getByRole("button", { name: "Choose it again" }),
      ).toBeVisible();

      await changeTheLibrary(page, [comicsGone()]);
      await expect(card).toContainText("Comics isn’t there");
      await expect(
        card.getByRole("button", { name: "Find the folder" }),
      ).toBeVisible();

      await changeTheLibrary(page, []);
      await expect(card).toHaveCount(0);
      expect(asked).toEqual([]);
    });

    test("keeps the focus on its button when the last series that could be opened goes too", async ({
      page,
    }) => {
      await page.goto("/");
      const find = page
        .getByRole("status")
        .filter({ hasText: "Comics isn’t there" })
        .getByRole("button", { name: "Find the folder" });
      await find.focus();

      connected = [];
      await changeTheLibrary(page, missing);

      await expect(page.getByRole("list", { name: "Series" })).toHaveCount(0);
      await expect(page.getByText("Your library is empty")).toHaveCount(0);
      await expect(find).toBeFocused();
    });

    test("takes the folder off the top bar's list too once it was found from the card", async ({
      page,
    }) => {
      await page.goto("/");
      const attention = page.getByRole("button", { name: /needs? attention/i });
      await expect(attention).toBeVisible();

      await page
        .getByRole("status")
        .filter({ hasText: "Comics isn’t there" })
        .getByRole("button", { name: "Find the folder" })
        .click();

      await expect(attention).toHaveCount(0);
    });

    test.describe("once they are shown anyway", () => {
      const AWAY_TITLE = AWAY[0]?.title ?? "";
      const CONNECTED_TITLE = CONNECTED[0]?.title ?? "";
      const LAST_CONNECTED_TITLE = CONNECTED.at(-1)?.title ?? "";
      const NOT_CONNECTED_OPACITY = "0.38";

      test.beforeEach(() => {
        missing = [{ ...comicsGone(), isShownAnyway: true }];
      });

      function tileOf(page: Page, title: string): Locator {
        return page
          .getByRole("list", { name: "Series" })
          .getByRole("listitem")
          .filter({ hasText: title });
      }

      test("marks each one Not connected and dims its cover, badge and progress", async ({
        page,
      }) => {
        await page.goto("/");
        const tile = tileOf(page, AWAY_TITLE);

        await expect(tile.getByText("Not connected")).toBeVisible();
        await expect(tile.locator("[data-slot=cover-dim]")).toHaveCSS(
          "opacity",
          NOT_CONNECTED_OPACITY,
        );
        await expect(tile.getByRole("progressbar")).toHaveCSS(
          "opacity",
          NOT_CONNECTED_OPACITY,
        );
        const badges = tile.locator("[data-slot=badges-dim]");
        await expect(badges).toHaveCSS("opacity", NOT_CONNECTED_OPACITY);
        await expect(
          badges.getByRole("img", { name: "3 unread" }),
        ).toBeVisible();
        await expect(tile.locator("[data-slot=not-connected]")).not.toHaveCSS(
          "opacity",
          NOT_CONNECTED_OPACITY,
        );
        await expect(tile.getByText(AWAY_TITLE)).not.toHaveCSS(
          "opacity",
          "0.38",
        );
      });

      test("lets the dimmed cover show through its dimmed badge", async ({
        page,
      }) => {
        await page.goto("/");
        const badge = tileOf(page, AWAY_TITLE).getByRole("img", {
          name: "3 unread",
        });

        await expect(badge).toBeVisible();
        expect(
          await badge.evaluate((element) => {
            const dims = [];
            for (
              let around = element.parentElement;
              around !== null;
              around = around.parentElement
            ) {
              if (getComputedStyle(around).opacity !== "1") {
                dims.push(around.querySelector("img") === null);
              }
            }
            return dims;
          }),
        ).toEqual([true]);
      });

      test("sets Not connected in label small, 11px on a 16px line at 500 with 0.5px tracking", async ({
        page,
      }) => {
        await page.goto("/");
        const words = tileOf(page, AWAY_TITLE).getByText("Not connected");

        await expect(words).toHaveCSS("font-size", "11px");
        await expect(words).toHaveCSS("line-height", "16px");
        await expect(words).toHaveCSS("font-weight", "500");
        await expect(words).toHaveCSS("letter-spacing", "0.5px");
      });

      test("leaves a series from a folder that is there as it was", async ({
        page,
      }) => {
        await page.goto("/");
        const tile = tileOf(page, CONNECTED_TITLE);

        await expect(tile.getByText("Not connected")).toHaveCount(0);
        await expect(tile.locator("[data-slot=cover-dim]")).toHaveCount(0);
        await expect(tile.getByRole("link")).toHaveCount(1);
      });

      test("cannot be opened, and says it is not connected", async ({
        page,
      }) => {
        await page.goto("/");
        const tile = tileOf(page, AWAY_TITLE);

        await expect(tile.getByRole("link")).toHaveCount(0);
        const group = tile.getByRole("group", {
          name: `${AWAY_TITLE}, not connected`,
        });
        await expect(group).toHaveAttribute("aria-disabled", "true");
        await group.click({ force: true });
        await expect(page).toHaveURL(/\/$/);
      });

      test("cannot be picked by a range from one series to another past them", async ({
        page,
      }) => {
        await page.goto("/");
        const link = tileOf(page, CONNECTED_TITLE).getByRole("link");
        const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
        await link.dispatchEvent("pointerdown", touch);
        await page.waitForTimeout(LONG_PRESS_MS);
        await page
          .getByRole("checkbox", { name: CONNECTED_TITLE })
          .dispatchEvent("pointerup", touch);

        await page
          .getByRole("checkbox", { name: LAST_CONNECTED_TITLE })
          .click({ modifiers: ["Shift"] });

        await expect(
          page.getByText(`${String(CONNECTED.length)} selected`).first(),
        ).toBeVisible();
      });

      test("cannot be picked, by a long press or Select all", async ({
        page,
      }) => {
        await page.goto("/");
        const link = tileOf(page, CONNECTED_TITLE).getByRole("link");
        const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
        await link.dispatchEvent("pointerdown", touch);
        await page.waitForTimeout(LONG_PRESS_MS);
        await page
          .getByRole("checkbox", { name: CONNECTED_TITLE })
          .dispatchEvent("pointerup", touch);
        await page.getByRole("button", { name: "Select all" }).click();

        await expect(
          page.getByText(`${String(CONNECTED.length)} selected`).first(),
        ).toBeVisible();
        await expect(
          tileOf(page, AWAY_TITLE).getByRole("checkbox"),
        ).toHaveCount(0);
      });
    });
  },
);
