import type { Locator, Page } from "@playwright/test";

import type { LibraryFilterChoices } from "../../src/lib/ipc/bindings.ts";
import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { easedBackProgress } from "../../src/lib/navigation/back-progress.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import type { FakeChannel } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  settle,
  TABLET_ON_ITS_SIDE,
  test,
  viewportOf,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID } from "./series-shelf.ts";

const LIBRARY = sampleSeries(6);
const SHELF = new FakeShelf([{ state: "notStarted" }, { state: "notStarted" }]);
const MANY_CHOICES: LibraryFilterChoices = {
  formats: ["comic", "manga", "book"],
  languages: ["ja", "en", "fr", "de"],
  tags: ["Slice of life", "Seinen", "Sea", "Cooking", "Travel", "School"],
  ratesAdult: true,
  keepsBookmarks: true,
  smart: ["quickReads", "forgotten", "duplicates"],
};
const HALFWAY = 0.5;
const FULL_PROGRESS = 1;
const SHRINK_WIDTH_PX = 48;
const SHRINK_HEIGHT_PX = 24;
const TOLERANCE_PX = 1;
const FIRST_FRAMES = 3;
const PHONE = { width: 412, height: 700 };
const TABLET_UPRIGHT = { width: 820, height: 1180 };
const backSwipes = new BackSwipes();
let systemReducedMotions: FakeChannel<boolean> | undefined;

test.use({
  platform: "android",
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    seriesOverview: (id) => SHELF.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      SHELF.backend().seriesBooks(id, listing, after),
    watchBackSwipes: backSwipes.watch,
    watchSystemReducedMotion: (channel) => {
      systemReducedMotions = channel;
      return null;
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  systemReducedMotions = undefined;
});

async function reportSystemReducedMotion(isReduced: boolean): Promise<void> {
  await expect.poll(() => systemReducedMotions).toBeDefined();
  await systemReducedMotions?.send(isReduced);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("nothing to measure");
  }
  return box;
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("list", { name: "Series" }).getByRole("listitem"),
  ).toHaveCount(LIBRARY.length);
}

async function openSheet(page: Page, name: string): Promise<Locator> {
  await openLibrary(page);
  await page.getByRole("button", { name }).click();
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

function openViewOptions(page: Page): Promise<Locator> {
  return openSheet(page, "View options");
}

async function expectSheetAtRest(sheet: Locator, rest: Box): Promise<void> {
  await expect
    .poll(async () => {
      const box = await boxOf(sheet);
      return [box.x, box.y, box.width, box.height].map(Math.round);
    })
    .toEqual([rest.x, rest.y, rest.width, rest.height].map(Math.round));
}

async function expectSheetShrunkBy(
  sheet: Locator,
  rest: Box,
  eased: number,
): Promise<void> {
  const widthLost = SHRINK_WIDTH_PX * eased;
  const proportional = rest.height * ((rest.width - widthLost) / rest.width);
  const shortened = rest.height - SHRINK_HEIGHT_PX * eased;
  await expect
    .poll(async () => (await boxOf(sheet)).width)
    .toBeCloseTo(rest.width - widthLost, 0);
  const box = await boxOf(sheet);
  expect(box.height).toBeGreaterThanOrEqual(
    Math.min(proportional, shortened) - TOLERANCE_PX,
  );
  expect(box.height).toBeLessThanOrEqual(
    Math.max(proportional, shortened) + TOLERANCE_PX,
  );
  expect(
    Math.abs(box.y + box.height - (rest.y + rest.height)),
  ).toBeLessThanOrEqual(TOLERANCE_PX);
  expect(
    Math.abs(box.x + box.width / 2 - (rest.x + rest.width / 2)),
  ).toBeLessThanOrEqual(TOLERANCE_PX);
}

async function expectPageStill(page: Page): Promise<void> {
  const main = page.getByRole("main");
  await expect(main).toHaveCSS("transform", "none");
  await expect(main).toHaveCSS("border-top-left-radius", "0px");
  await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
}

const PHONE_SIZES = [
  PHONE,
  { width: 390, height: 844 },
  { width: 412, height: 915 },
] as const;

for (const size of PHONE_SIZES) {
  test.describe(`a bottom sheet while a back gesture is held on a ${String(size.width)} by ${String(size.height)} phone`, () => {
    test.use({ viewport: size });

    test("shrinks 48 px narrower and 24 px shorter at full progress, about its bottom edge, the page still", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));
      await expectPageStill(page);
    });

    test("shrinks by the eased share of that at half progress", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);

      await backSwipes.send(started());
      await backSwipes.send(moved(HALFWAY));

      await expectSheetShrunkBy(sheet, rest, easedBackProgress(HALFWAY));
    });

    test("shrinks its content evenly by the horizontal factor", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const content = sheet.locator(":scope > *").nth(1);
      const rest = await boxOf(content);
      const factor = (await boxOf(sheet)).width;

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expect
        .poll(async () => (await boxOf(content)).width / rest.width)
        .toBeCloseTo((factor - SHRINK_WIDTH_PX) / factor, 2);
      const shrunk = await boxOf(content);
      expect(shrunk.height / rest.height).toBeCloseTo(
        shrunk.width / rest.width,
        2,
      );
    });

    test("keeps every part of the sheet at its resting offset from the sheet's top, scaled by the horizontal factor", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const parts = sheet.locator(":scope > *");
      const restTop = (await boxOf(sheet)).y;
      const restOffsets: number[] = [];
      for (let at = 0; at < (await parts.count()); at += 1) {
        restOffsets.push((await boxOf(parts.nth(at))).y - restTop);
      }
      const restWidth = (await boxOf(sheet)).width;

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      const factor = (restWidth - SHRINK_WIDTH_PX) / restWidth;
      await expect
        .poll(async () => (await boxOf(sheet)).width)
        .toBeCloseTo(restWidth - SHRINK_WIDTH_PX, 0);
      const heldTop = (await boxOf(sheet)).y;
      expect(Math.max(...restOffsets)).toBeGreaterThan(SHRINK_HEIGHT_PX);
      for (const [at, offset] of restOffsets.entries()) {
        const top = (await boxOf(parts.nth(at))).y - heldTop;
        expect(Math.abs(top - offset * factor)).toBeLessThanOrEqual(
          TOLERANCE_PX,
        );
      }
    });

    test("returns to rest when the gesture is cancelled", async ({ page }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));
      await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));

      await backSwipes.send({ kind: "cancelled" });

      await expectSheetAtRest(sheet, rest);
      await expect(sheet).toBeVisible();
      await expectPageStill(page);
    });

    test("opens at rest again once back has closed it", async ({ page }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));
      await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));
      await page.goBack();
      await expect(sheet).toBeHidden();

      await page.getByRole("button", { name: "View options" }).click();
      const reopened = page.getByRole("dialog", { name: "View options" });
      await expect(reopened).toBeVisible();
      await settle(reopened);

      await expectSheetAtRest(reopened, rest);
      await expect(reopened).not.toHaveAttribute("data-back", /.*/);
      const part = reopened.locator(":scope > *").nth(1);
      await expect(part).toHaveCSS("scale", "none");
    });

    test("opens at rest when it is opened again within its slide out", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));
      await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));
      const reopening = page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            addEventListener(
              "popstate",
              () => {
                setTimeout(() => {
                  document
                    .querySelector<HTMLElement>('[aria-label="View options"]')
                    ?.click();
                  resolve();
                }, 60);
              },
              { once: true },
            );
          }),
      );

      await page.goBack();
      await reopening;

      const reopened = page.getByRole("dialog", { name: "View options" });
      await expect(reopened).toBeVisible();
      await settle(reopened);
      await expectSheetAtRest(reopened, rest);
      await expect(reopened).not.toHaveAttribute("data-back", /.*/);
    });

    test("slides out when it is closed within the spring back", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      await page.evaluate(() => {
        const ran: string[] = [];
        Object.assign(window, { ranTransitions: ran });
        document.addEventListener("transitionrun", (event) => {
          if (
            event.target instanceof Element &&
            event.target.getAttribute("role") === "dialog"
          ) {
            ran.push(event.propertyName);
          }
        });
      });
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await backSwipes.send({ kind: "cancelled" });
      await expect(sheet).toHaveAttribute("data-back", "cancelling");
      await page.keyboard.press("Escape");

      await expect(sheet).toBeHidden();
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { ranTransitions: string[] }).ranTransitions,
        ),
      ).toContain("translate");
    });

    test("closes from its shrunken size when back goes through, with no snap back to full size first", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));
      await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));
      const widths = page.evaluate(
        ({ frames }) =>
          new Promise<number[]>((resolve) => {
            addEventListener(
              "popstate",
              () => {
                const seen: number[] = [];
                const sample = () => {
                  const open = document.querySelector('[role="dialog"]');
                  seen.push(open?.getBoundingClientRect().width ?? 0);
                  if (seen.length === frames) {
                    resolve(seen);
                    return;
                  }
                  requestAnimationFrame(sample);
                };
                requestAnimationFrame(sample);
              },
              { once: true },
            );
          }),
        { frames: FIRST_FRAMES },
      );

      await page.goBack();

      for (const width of await widths) {
        expect(width).toBeLessThan(rest.width - SHRINK_WIDTH_PX / 2);
      }
      await expect(sheet).toBeHidden();
      await expectPageStill(page);
    });

    test("shrinks again on the next gesture once a cancelled one has returned it to rest", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);
      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));
      await backSwipes.send({ kind: "cancelled" });
      await expectSheetAtRest(sheet, rest);

      await backSwipes.send(started());
      await backSwipes.send(moved(HALFWAY));

      await expectSheetShrunkBy(sheet, rest, easedBackProgress(HALFWAY));
    });

    test("keeps its size while held when reduced motion is on, and closes on back", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetAtRest(sheet, rest);
      await page.goBack();
      await expect(sheet).toBeHidden();
    });

    test("keeps its size while held once the phone removes animations with the app open", async ({
      page,
    }) => {
      const sheet = await openViewOptions(page);
      await reportSystemReducedMotion(true);
      const rest = await boxOf(sheet);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetAtRest(sheet, rest);
      await page.goBack();
      await expect(sheet).toBeHidden();
    });

    test("keeps its size while held when the app's sheet motion is off", async ({
      page,
    }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(key, "sheets");
      }, ANIMATIONS_PREFERENCE_KEY);
      const sheet = await openViewOptions(page);
      const rest = await boxOf(sheet);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetAtRest(sheet, rest);
      await page.goBack();
      await expect(sheet).toBeHidden();
    });

    test("keeps a dialog the size it is", async ({ page }) => {
      await page.goto("/settings/advanced");
      await page.getByRole("button", { name: /^Keep Undo for/ }).click();
      const dialog = page.getByRole("dialog", { name: "Keep Undo for" });
      await expect(dialog).toBeVisible();
      await settle(dialog);
      const rest = await boxOf(dialog);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetAtRest(dialog, rest);
    });

    test("shrinks no sheet below a menu that holds the gesture", async ({
      page,
    }) => {
      const sheet = await openSheet(page, "Sort and filter");
      const rest = await boxOf(sheet);
      await sheet.getByRole("combobox", { name: "Sort by" }).click();
      const menu = page.getByRole("listbox", { name: "Sort by" });
      await expect(menu).toBeVisible();
      const menuRest = await boxOf(menu);

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expectSheetAtRest(sheet, rest);
      await expectSheetAtRest(menu, menuRest);
    });

    test("shrinks a sheet that fills its height with its content in proportion, leaving no gap under it", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      await page
        .getByRole("button", { name: `More for ${SHELF.titleOf(0)}` })
        .click();
      const sheet = page.getByRole("dialog", { name: SHELF.titleOf(0) });
      await expect(sheet).toBeVisible();
      await settle(sheet);
      const last = sheet.locator(":scope > *").last();
      const rest = await boxOf(sheet);
      const restGap =
        rest.y +
        rest.height -
        (await boxOf(last)).y -
        (await boxOf(last)).height;
      const factor = (rest.width - SHRINK_WIDTH_PX) / rest.width;

      await backSwipes.send(started());
      await backSwipes.send(moved(FULL_PROGRESS));

      await expect
        .poll(async () => (await boxOf(sheet)).width)
        .toBeCloseTo(rest.width - SHRINK_WIDTH_PX, 0);
      const surface = await boxOf(sheet);
      const content = await boxOf(last);
      expect(
        Math.abs(surface.height - rest.height * factor),
      ).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(
        Math.abs(
          surface.y +
            surface.height -
            (content.y + content.height) -
            restGap * factor,
        ),
      ).toBeLessThanOrEqual(TOLERANCE_PX);
    });

    test.describe("a Sort and filter sheet tall enough to scroll", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          appInfo: () => fakeAppInfo("android"),
          librarySeries: pagedSeries(() => LIBRARY),
          librarySeriesCount: () => LIBRARY.length,
          libraryFilterChoices: () => MANY_CHOICES,
          watchBackSwipes: backSwipes.watch,
        },
      });

      async function openTallSheet(page: Page): Promise<Locator> {
        const sheet = await openSheet(page, "Sort and filter");
        const isScrolling = await sheet
          .locator(".overflow-y-auto")
          .evaluate((element) => element.scrollHeight > element.clientHeight);
        expect(isScrolling).toBe(true);
        return sheet;
      }

      async function holdAtFullProgress(sheet: Locator): Promise<Box> {
        const rest = await boxOf(sheet);
        await backSwipes.send(started());
        await backSwipes.send(moved(FULL_PROGRESS));
        await expect
          .poll(async () => (await boxOf(sheet)).width)
          .toBeLessThan(rest.width - SHRINK_WIDTH_PX / 2);
        return rest;
      }

      test("ends 24 px shorter than it rests with more of the list showing", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        const body = sheet.locator(".overflow-y-auto");
        const rest = await boxOf(sheet);
        const restBody = await boxOf(body);

        await holdAtFullProgress(sheet);

        const surface = await boxOf(sheet);
        expect(
          Math.abs(surface.height - (rest.height - SHRINK_HEIGHT_PX)),
        ).toBeLessThanOrEqual(TOLERANCE_PX);
        const held = await body.evaluate((element) => element.clientHeight);
        expect(held).toBeGreaterThan(
          restBody.height * (1 - SHRINK_WIDTH_PX / rest.width),
        );
      });

      test("keeps a body scrolled to its end at its end once the gesture is cancelled", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        const body = sheet.locator(".overflow-y-auto");
        const distanceFromEnd = () =>
          body.evaluate(
            (element) =>
              element.scrollHeight - element.clientHeight - element.scrollTop,
          );
        await body.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        expect(await distanceFromEnd()).toBe(0);

        await holdAtFullProgress(sheet);
        await backSwipes.send({ kind: "cancelled" });

        await expect(sheet).not.toHaveAttribute("data-back", /.*/);
        expect(await distanceFromEnd()).toBe(0);
      });

      test("keeps a body scrolled within the extra height where it was once the gesture is cancelled", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        const body = sheet.locator(".overflow-y-auto");
        const before = await body.evaluate((element) => {
          element.scrollTop = element.scrollHeight - element.clientHeight - 10;
          return element.scrollTop;
        });

        await holdAtFullProgress(sheet);
        await backSwipes.send({ kind: "cancelled" });

        await expect(sheet).not.toHaveAttribute("data-back", /.*/);
        expect(await body.evaluate((element) => element.scrollTop)).toBe(
          before,
        );
      });

      test("keeps the pinned footer at the surface's bottom, scaled with the sheet, while held", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        const footer = sheet.getByRole("button", { name: /^Show \d+ series$/ });
        const rest = await boxOf(sheet);
        const restButton = await boxOf(footer);
        const restGap =
          rest.y + rest.height - (restButton.y + restButton.height);

        await holdAtFullProgress(sheet);

        const surface = await boxOf(sheet);
        const button = await boxOf(footer);
        const factor = (rest.width - SHRINK_WIDTH_PX) / rest.width;
        expect(
          Math.abs(
            surface.y +
              surface.height -
              (button.y + button.height) -
              restGap * factor,
          ),
        ).toBeLessThanOrEqual(TOLERANCE_PX);
      });

      test("leaves no empty strip at the surface's bottom while held", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        await holdAtFullProgress(sheet);

        const surface = await boxOf(sheet);
        const isFilled = await sheet.evaluate(
          (element, at) => {
            const found = document.elementFromPoint(at.x, at.y);
            return found !== null && found !== element;
          },
          {
            x: surface.x + surface.width / 2,
            y: surface.y + surface.height - 2,
          },
        );

        expect(isFilled).toBe(true);
      });

      test("keeps the body's scroll position through the hold and the cancel", async ({
        page,
      }) => {
        const sheet = await openTallSheet(page);
        const body = sheet.locator(".overflow-y-auto");
        await body.evaluate((element) => {
          element.scrollTop = 20;
        });
        const before = await body.evaluate((element) => element.scrollTop);

        await holdAtFullProgress(sheet);

        expect(await body.evaluate((element) => element.scrollTop)).toBe(
          before,
        );
        await backSwipes.send({ kind: "cancelled" });
        await expect
          .poll(() => body.evaluate((element) => element.scrollTop))
          .toBe(before);
      });
    });
  });
}

test.describe("View options, which nearly fills a short phone", () => {
  test.use({ viewport: PHONE });

  test("keeps the scrolling body's bottom at the surface's bottom while held", async ({
    page,
  }) => {
    const sheet = await openViewOptions(page);
    const body = sheet.locator(".overflow-auto");

    await backSwipes.send(started());
    await backSwipes.send(moved(FULL_PROGRESS));

    await expect
      .poll(async () => {
        const surface = await boxOf(sheet);
        const scroller = await boxOf(body);
        return Math.abs(
          surface.y + surface.height - (scroller.y + scroller.height),
        );
      })
      .toBeLessThanOrEqual(TOLERANCE_PX);
  });

  test("leaves no empty strip under the body while held", async ({ page }) => {
    const sheet = await openViewOptions(page);
    const body = sheet.locator(".overflow-auto");
    await backSwipes.send(started());
    await backSwipes.send(moved(FULL_PROGRESS));
    await expect
      .poll(async () => (await boxOf(sheet)).width)
      .toBeLessThan((await boxOf(body)).width + SHRINK_WIDTH_PX);

    const surface = await boxOf(sheet);
    const isBodyAtTheBottom = await body.evaluate(
      (element, at) => {
        const found = document.elementFromPoint(at.x, at.y);
        return found !== null && element.contains(found);
      },
      { x: surface.x + surface.width / 2, y: surface.y + surface.height - 2 },
    );

    expect(isBodyAtTheBottom).toBe(true);
  });

  test("keeps the body's scroll position through the hold and the cancel", async ({
    page,
  }) => {
    const sheet = await openViewOptions(page);
    const body = sheet.locator(".overflow-auto");
    await body.evaluate((element) => {
      element.scrollTop = 20;
    });
    const before = await body.evaluate((element) => element.scrollTop);

    await backSwipes.send(started());
    await backSwipes.send(moved(FULL_PROGRESS));

    await expect
      .poll(async () => (await boxOf(sheet)).width)
      .toBeLessThan((await boxOf(body)).width + SHRINK_WIDTH_PX);
    expect(await body.evaluate((element) => element.scrollTop)).toBe(before);
    await backSwipes.send({ kind: "cancelled" });
    await expect
      .poll(() => body.evaluate((element) => element.scrollTop))
      .toBe(before);
  });
});

test.describe("Sort and filter on a tablet", () => {
  test("is a sheet when the tablet is held upright, and shrinks while back is held as a phone's does", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET_UPRIGHT);
    const sheet = await openSheet(page, "Sort and filter");
    const rest = await boxOf(sheet);

    await backSwipes.send(started());
    await backSwipes.send(moved(FULL_PROGRESS));

    await expectSheetShrunkBy(sheet, rest, easedBackProgress(FULL_PROGRESS));
    await page.goBack();
    await expect(sheet).toBeHidden();
  });

  test("is a dialog when the tablet is on its side, so it keeps its size while back is held", async ({
    page,
  }) => {
    await page.setViewportSize(TABLET_ON_ITS_SIDE);
    const sheet = await openSheet(page, "Sort and filter");
    const rest = await boxOf(sheet);

    await backSwipes.send(started());
    await backSwipes.send(moved(FULL_PROGRESS));

    await expectSheetAtRest(sheet, rest);
    await page.goBack();
    await expect(sheet).toBeHidden();
  });
});

test("leaves a sheet a back gesture holds where it is when it is dragged down", async ({
  page,
}) => {
  test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
  const sheet = await openViewOptions(page);
  const rest = await boxOf(sheet);
  await backSwipes.send(started(), moved(HALFWAY));
  await expect(sheet).toHaveAttribute("data-back", "held");
  await settle(sheet);
  const held = await boxOf(sheet);
  const title = await boxOf(sheet.getByRole("heading").first());
  const x = title.x + title.width / 2;
  const y = title.y + title.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + rest.height / 2, { steps: 8 });

  expect((await boxOf(sheet)).y).toBeCloseTo(held.y, 0);
  await page.mouse.up();
  await backSwipes.send({ kind: "cancelled" });
  await expectSheetAtRest(sheet, rest);
});
