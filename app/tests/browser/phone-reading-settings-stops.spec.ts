import type { Locator, Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  type Box,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  pixelAt,
  screenshotPixels,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  holdControls,
  NOT_STARTED,
  openLongStrip,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  tallStripBackend,
  tapForTheControls,
} from "./reader-book.ts";
import {
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";
import { devToolsFinger, fingerOn } from "./touch-finger.ts";

const LOW = 0.3;
const MEDIUM = 0.54;
const HIGH = 0.74;
const ON_ITS_SIDE = 0.86;
const FIRST_ROW = 60;
const LEAST_PAGE = 60;
const SYSTEM_BAR = 24;
const TOUCH_TARGETS = { android: 48, ios: 44 };
const BACK_PROGRESS = 0.7;
const RESTING_FRAMES = 10;
const LAST_STEP_SHARE = 0.03;
const FRAME_MS = 1000 / 60;
const SLOWED_TIMES = 1000;
const backSwipes = new BackSwipes();
const backend = { ...DEFAULT_BACKEND, watchBackSwipes: backSwipes.watch };

function settingsButton(page: Page): Locator {
  return page.getByRole("button", { name: "Reading settings", exact: true });
}

function settingsSheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Reading settings" });
}

async function focusAndTap(button: Locator): Promise<void> {
  await pressControl(button, "tap");
}

/** Holds the controls by the page slider, as a sheet opened from a button focused as if from a keyboard shows its own first button's label, and the next tap outside then closes only that. */
async function tapUnlabelled(button: Locator): Promise<void> {
  await holdControls(button.page().getByRole("slider", { name: "Page" }));
  await button.tap();
}

async function openSettings(page: Page, press = focusAndTap): Promise<Locator> {
  await page.evaluate(
    (inset) => {
      document.documentElement.style.setProperty("--system-inset-top", inset);
      document.documentElement.style.setProperty(
        "--system-inset-bottom",
        inset,
      );
    },
    `${String(SYSTEM_BAR)}px`,
  );
  await press(settingsButton(page));
  const sheet = settingsSheet(page);
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function expectHeight(sheet: Locator, share: number): Promise<void> {
  const height = viewportOf(sheet.page()).height;
  await expect
    .poll(async () => (await boxOf(sheet)).height)
    .toBeCloseTo(height * share, 0);
  await expect
    .poll(async () => {
      const box = await boxOf(sheet);
      return box.y + box.height;
    })
    .toBeCloseTo(height, 0);
}

async function closeSettings(
  sheet: Locator,
  platform: string | undefined,
): Promise<void> {
  await sheet
    .getByRole("button", {
      name: platform === "ios" ? "Done" : "Close reading settings",
      exact: true,
    })
    .tap();
}

/** Makes the close of the drawer and the growth of the page behind it all but stand still, though still running, as the reader follows a drawer only while it runs. */
async function slowTheClose(page: Page): Promise<void> {
  const slowed = await page.evaluate((times) => {
    const natural = getComputedStyle(document.documentElement);
    return ["--native-duration-sheet-in", "--native-duration-sheet-out"]
      .map((token) => {
        const duration = natural.getPropertyValue(token);
        return `${token}: calc(${duration} * ${String(times)}) !important;`;
      })
      .join(" ");
  }, SLOWED_TIMES);
  await page.addStyleTag({ content: `:root, :root * { ${slowed} }` });
}

/** Takes a slowed close to its end one screen frame at a time, however late the browser draws, and notes how much of its full width the page has at each. */
function sharesThroughTheClose(page: Page): Promise<number[]> {
  return page.locator("[data-reader-preview]").evaluate(
    async (preview, { times, frameMs }) => {
      const drawn = (): Promise<unknown> =>
        new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(done));
        });
      const lengthOf = (move: Animation): number =>
        Number(move.effect?.getComputedTiming().endTime);
      const slowed = (): Animation[] =>
        document
          .getAnimations()
          .filter((move) => lengthOf(move) >= frameMs * times);
      const noted: number[] = [];
      const note = async (): Promise<void> => {
        await drawn();
        noted.push(
          preview.getBoundingClientRect().width /
            (preview as HTMLElement).offsetWidth,
        );
      };
      while (slowed().length === 0) {
        await drawn();
      }
      for (let at = 0; slowed().length > 0; at += frameMs * times) {
        for (const move of slowed()) {
          if (at < lengthOf(move)) {
            move.currentTime = at;
          } else {
            move.finish();
          }
        }
        await note();
      }
      await note();
      return noted;
    },
    { times: SLOWED_TIMES, frameMs: FRAME_MS },
  );
}

/** Notes how much of its full width the page has, frame by frame, until it has stood at full size for a while. */
function previewShares(page: Page): Promise<number[]> {
  return page.evaluate(
    (restingFrames) =>
      new Promise<number[]>((done) => {
        const preview = document.querySelector<HTMLElement>(
          "[data-reader-preview]",
        );
        if (preview === null) {
          throw new Error("the reader shows no page");
        }
        const shares: number[] = [];
        let resting = 0;
        const note = (): void => {
          const share =
            preview.getBoundingClientRect().width / preview.offsetWidth;
          shares.push(share);
          resting = share === 1 ? resting + 1 : 0;
          if (resting < restingFrames) {
            requestAnimationFrame(note);
          } else {
            done(shares);
          }
        };
        requestAnimationFrame(note);
      }),
    RESTING_FRAMES,
  );
}

function showControls(page: Page): Locator {
  return page.getByRole("button", { name: "Show the controls" });
}

async function dragFrom(page: Page, target: Locator, distance: number) {
  const box = await boxOf(target);
  const finger = await devToolsFinger(
    page,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { steps: 4 },
  );
  await finger.to(0, distance);
  return finger;
}

async function iPhoneDrag(
  browserName: string,
  target: Locator,
  distance: number,
) {
  const box = await boxOf(target);
  const finger = await fingerOn(
    target.page(),
    browserName,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    { steps: 4 },
  );
  await finger.to(0, distance);
  return finger;
}

/** Expects the whole page above the sheet, and answers where it is drawn. */
async function pageAbove(page: Page, sheet: Locator): Promise<Box> {
  const preview = page.locator("[data-reader-preview]");
  await settle(preview);
  await expect(preview).not.toHaveCSS("transform", "none");
  const art = preview.getByRole("img", {
    name: "Page 14",
    exact: true,
    includeHidden: true,
  });
  await expect(art).toBeVisible();
  const frame = await boxOf(art);
  expect(frame.y).toBeGreaterThanOrEqual(0);
  expect(frame.y + frame.height).toBeLessThanOrEqual(
    (await boxOf(sheet)).y + 1,
  );
  return frame;
}

async function expectPreviewAbove(page: Page, sheet: Locator): Promise<void> {
  const frame = await pageAbove(page, sheet);
  const pixels = await screenshotPixels(page, {
    x: Math.round(frame.x + frame.width / 2),
    y: Math.round(frame.y + frame.height / 4),
    width: 1,
    height: 1,
  });
  expect(pixelAt(pixels, 0, 0)).toEqual([217, 212, 200, 255]);
}

/** Names what a reader could not read or tap in the open tab: words outside their own control or past the sheet's sides, and a control under the platform's touch target. */
function faultsIn(
  tab: Locator,
  platform: keyof typeof TOUCH_TARGETS,
): Promise<string[]> {
  return tab.evaluate((panel, target) => {
    const slack = 1;
    const sheet = panel.closest("[role=dialog]")?.getBoundingClientRect();
    if (sheet === undefined) {
      throw new Error("the tab is in no sheet");
    }
    const outside = (inner: DOMRect, outer: DOMRect) =>
      inner.left < outer.left - slack ||
      inner.right > outer.right + slack ||
      inner.top < outer.top - slack ||
      inner.bottom > outer.bottom + slack;
    const faults: string[] = [];
    const words = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    while (words.nextNode() !== null) {
      const text = words.currentNode;
      const parent = text.parentElement;
      const own = parent?.getBoundingClientRect();
      if (own === undefined || own.width <= slack) {
        continue;
      }
      const holder = parent
        ?.closest("button, li, label")
        ?.getBoundingClientRect();
      for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const box = range.getBoundingClientRect();
        if (
          box.left < sheet.left ||
          box.right > sheet.right ||
          (holder !== undefined && outside(box, holder))
        ) {
          faults.push(`${word[0]} is cut`);
        }
      }
    }
    for (const control of panel.querySelectorAll(
      "button, textarea, [role=radio]",
    )) {
      const { width, height } = control.getBoundingClientRect();
      if (Math.min(width, height) < target - slack / 2) {
        const name = control.getAttribute("aria-label") ?? control.textContent;
        faults.push(`${name} is ${String(width)} by ${String(height)}`);
      }
    }
    return faults;
  }, TOUCH_TARGETS[platform]);
}

test.describe("the phone Reading settings sheet", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(
      platform !== "android" && platform !== "ios",
      "phone reading settings",
    );
    backSwipes.forget();
  });

  test.describe("paged reading", () => {
    test.use({
      backend: readerBackend(backend, {
        reading: { state: "started", page: 14 },
        startPage: 13,
      }),
    });

    test.beforeEach(async ({ page }) => {
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(settingsButton(page)).toBeVisible();
    });

    test("previews the current page at all three heights and returns to reading when closed", async ({
      page,
      platform,
    }) => {
      const sheet = await openSettings(page);
      const header = page.locator("main > header");
      const footer = page.locator("main > div").filter({
        has: page.getByRole("slider", {
          name: "Page",
          exact: true,
          includeHidden: true,
        }),
      });
      await expectHeight(sheet, MEDIUM);
      await expectPreviewAbove(page, sheet);
      await expect(header).toHaveCSS("opacity", "0");
      await expect(footer).toHaveCSS("opacity", "0");

      await sheet.getByRole("button", { name: "Expand", exact: true }).tap();
      await expectHeight(sheet, HIGH);
      await expectPreviewAbove(page, sheet);
      await sheet.getByRole("button", { name: "Collapse", exact: true }).tap();
      await expectHeight(sheet, LOW);
      await expectPreviewAbove(page, sheet);
      await sheet
        .getByRole("button", {
          name: platform === "ios" ? "Done" : "Close reading settings",
          exact: true,
        })
        .tap();

      await expect(sheet).toBeHidden();
      await expect(page.locator("[data-reader-preview]")).toHaveCSS(
        "transform",
        "none",
      );
      await expect(header).toHaveCSS("opacity", "0");
      await expect(footer).toHaveCSS("opacity", "0");
      await expect(page.locator("[data-reader-resting-count]")).toContainText(
        "14",
      );
      await expect(page.locator("main > h1")).toBeFocused();
      await showControls(page).tap();
      await expect(header).toHaveCSS("opacity", "1");
      await expect(footer).toHaveCSS("opacity", "1");
      await expect(page.getByRole("slider", { name: "Page" })).toHaveAttribute(
        "aria-valuetext",
        /^Page 14 /,
      );
    });

    test("grows the page to its full size without a last step when closed", async ({
      page,
      platform,
    }) => {
      const sheet = await openSettings(page);
      await slowTheClose(page);
      await closeSettings(sheet, platform);
      const shares = await sharesThroughTheClose(page);

      const start = shares[0] ?? 1;
      const full = shares.indexOf(1);
      const [earlier = 0, before = 0] = shares.slice(full - 2, full);
      expect(start).toBeLessThan(1 - MEDIUM + LAST_STEP_SHARE);
      expect(before).toBeGreaterThan(start);
      expect(1 - before).toBeLessThan(LAST_STEP_SHARE);
      expect(1 - before).toBeLessThanOrEqual(before - earlier);
      expect(shares.at(-1)).toBe(1);
      expect(shares).toEqual(shares.toSorted((one, other) => one - other));
      await expect(sheet).toBeHidden();
    });

    test("puts the page at its full size at once when closed with reduced motion", async ({
      page,
      platform,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const sheet = await openSettings(page);
      const watched = previewShares(page);
      await closeSettings(sheet, platform);

      const shares = await watched;
      expect(shares[0]).toBeLessThan(1 - MEDIUM + LAST_STEP_SHARE);
      expect(new Set(shares).size).toBe(2);
      await expect(sheet).toBeHidden();
    });

    test("keeps a zoomed page at the same pan position after resizing and closing", async ({
      page,
    }) => {
      const area = page.locator('[data-shown-page="14"]');
      const art = area.getByRole("img", { name: "Page 14", exact: true });
      const fitted = await boxOf(art);
      await page.locator("main").dispatchEvent("wheel", {
        ctrlKey: true,
        deltaY: -20,
      });
      await expect
        .poll(async () => (await boxOf(art)).width)
        .toBeGreaterThan(fitted.width);
      await tapForTheControls(page);
      await expect(settingsButton(page)).toBeVisible();
      await area.evaluate((node) => {
        node.scrollLeft = 47;
      });
      await expect
        .poll(() => area.evaluate((node) => node.scrollLeft))
        .toBe(47);
      const zoomed = await boxOf(art);
      await pressControl(settingsButton(page), "tap");
      await panelAtRest(page);
      const sheet = settingsSheet(page);
      await expectHeight(sheet, MEDIUM);
      await sheet.getByRole("button", { name: "Expand", exact: true }).tap();
      await expectHeight(sheet, HIGH);
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect.poll(() => boxOf(art)).toEqual(zoomed);
    });

    test("recovers from rotating mid-drag and follows the grip and title on the next drag", async ({
      page,
      platform,
    }) => {
      const sheet = await openSettings(page);
      const handle = sheet.locator("[data-sheet-handle]");
      const preview = page.locator("[data-reader-preview]");
      const viewport = viewportOf(page);
      async function drag(target: Locator, distance: number): Promise<void> {
        const box = await boxOf(target);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + distance, { steps: 5 });
      }
      await drag(handle, -60);
      await expectHeight(sheet, MEDIUM + 60 / viewport.height);
      await page.setViewportSize({ width: 700, height: 390 });
      await expectHeight(sheet, platform === "ios" ? ON_ITS_SIDE : MEDIUM);
      await expect
        .poll(async () => {
          const frame = await boxOf(preview);
          return frame.y + frame.height - (await boxOf(sheet)).y;
        })
        .toBeCloseTo(0, 0);
      await page.mouse.up();
      await page.setViewportSize(viewport);
      await expectHeight(sheet, MEDIUM);

      await drag(handle, -100);
      await expectHeight(sheet, MEDIUM + 100 / viewport.height);
      await expectPreviewAbove(page, sheet);
      await page.mouse.up();
      await expectHeight(sheet, HIGH);
      const title = sheet.locator("[data-sheet-drag]");
      await drag(title, 180);
      await expectHeight(sheet, HIGH - 180 / viewport.height);
      await expectPreviewAbove(page, sheet);
      await page.mouse.up();
      await expectHeight(sheet, MEDIUM);
      await drag(title, viewport.height * 0.4);
      await page.mouse.up();
      await expect(sheet).toBeHidden();
      await expect(preview).toHaveCSS("transform", "none");
    });

    test.describe("with a note on the page", () => {
      test.use({
        backend: {
          ...readerBackend(backend),
          openBook: () => ({
            ...readerBook(NOT_STARTED),
            bookmarkedPages: [0],
          }),
          bookmarkNote: () => "Look for the lantern in the tower.",
        },
      });

      for (const width of [390, 320]) {
        for (const scale of [1, 1.3, 2]) {
          test(`cuts no words and keeps whole touch areas at ${String(width)}px and ${String(scale * 100)}% text`, async ({
            page,
            platform,
          }) => {
            if (platform !== "android" && platform !== "ios") {
              throw new Error("only a phone sorts its settings into tabs");
            }
            await setTextScale(page, scale);
            await page.setViewportSize({ width, height: 844 });
            await page.reload();
            await expect(settingsButton(page)).toBeVisible();
            await openSettings(page);
            for (const tab of [
              "Page",
              "Controls",
              "Session",
              "Notes",
            ] as const) {
              await showReadingSettingsTab(page, tab);
              if (tab === "Controls") {
                await new ReaderChoice(settingsSheet(page), {
                  field: "Tap zones",
                }).choose("Custom");
              }
              expect
                .soft(
                  await faultsIn(
                    settingsSheet(page).getByRole("tabpanel"),
                    platform,
                  ),
                  tab,
                )
                .toEqual([]);
            }
          });
        }
      }
    });

    test.describe("an iPhone's lowest stop", () => {
      test.beforeEach(({ platform, hasTouch }) => {
        test.skip(platform !== "ios" || !hasTouch, "an iPhone's lowest stop");
      });

      for (const size of [
        { width: 320, height: 568, high: HIGH, toHigh: ["Expand"] },
        { width: 568, height: 320, high: ON_ITS_SIDE, toHigh: [] },
      ]) {
        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`shows and opens its first setting under the page at ${String(size.width)} by ${String(size.height)} and ${String(scale * 100)}% text`, async ({
            page,
            browserName,
          }) => {
            await setTextScale(page, scale);
            await page.setViewportSize(size);
            await page.reload();
            const sheet = await openSettings(page);
            const handle = sheet.locator("[data-sheet-handle]");
            for (const name of size.toHigh) {
              await sheet.getByRole("button", { name, exact: true }).tap();
            }
            await expectHeight(sheet, size.high);
            await sheet
              .getByRole("button", { name: "Collapse", exact: true })
              .tap();
            await settle(sheet);

            const shown = await pageAbove(page, sheet);
            expect(shown.height).toBeGreaterThanOrEqual(LEAST_PAGE);
            const low = (await boxOf(sheet)).height;
            const preset = sheet.getByRole("combobox", { name: "Preset" });
            await expect(preset).toBeInViewport({ ratio: 1 });
            const control = await boxOf(preset);
            expect(control.height).toBeGreaterThanOrEqual(TOUCH_TARGETS.ios);
            expect(control.y + control.height).toBeLessThanOrEqual(
              size.height - SYSTEM_BAR,
            );
            await page.touchscreen.tap(
              control.x + control.width / 2,
              control.y + control.height / 2,
            );
            await expect(page.getByRole("listbox")).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(page.getByRole("listbox")).toHaveCount(0);

            const up = await iPhoneDrag(browserName, handle, low - size.height);
            await up.release();
            await expectHeight(sheet, size.high);
          });
        }
      }

      test("follows one finger from the grip up to its highest stop and down to its lowest", async ({
        page,
        browserName,
      }) => {
        const sheet = await openSettings(page);
        const handle = sheet.locator("[data-sheet-handle]");
        const height = viewportOf(page).height;
        const finger = await iPhoneDrag(
          browserName,
          handle,
          -(HIGH - MEDIUM) * height,
        );
        await expectHeight(sheet, HIGH);
        await finger.to(0, 0);
        await expectHeight(sheet, MEDIUM);
        await finger.to(0, (MEDIUM - LOW) * height);
        await expectHeight(sheet, LOW);
        await finger.release();
        await expectHeight(sheet, LOW);
      });

      test("closes when a finger lets the grip go below the lowest stop", async ({
        page,
        browserName,
      }) => {
        const sheet = await openSettings(page);
        const finger = await iPhoneDrag(
          browserName,
          sheet.locator("[data-sheet-handle]"),
          (MEDIUM - LOW / 2) * viewportOf(page).height,
        );
        await finger.release();
        await expect(sheet).toBeHidden();
      });
    });

    test.describe("Android touch and Back", () => {
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android touch and Back");
      });

      test("follows the finger from the grip and header, settles at three heights and dismisses below them", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        const handle = sheet.locator("[data-sheet-handle]");
        const header = sheet.locator("[data-sheet-drag]");
        const height = viewportOf(page).height;
        const up = await dragFrom(page, handle, -(HIGH - MEDIUM) * height);
        await expectHeight(sheet, HIGH);
        await up.release();
        await expectHeight(sheet, HIGH);

        const down = await dragFrom(page, header, (HIGH - MEDIUM) * height);
        await expectHeight(sheet, MEDIUM);
        await down.release();
        await expectHeight(sheet, MEDIUM);

        const lower = await dragFrom(page, handle, (MEDIUM - LOW) * height);
        await lower.release();
        await expectHeight(sheet, LOW);

        const dismiss = await dragFrom(page, header, 160);
        await dismiss.release();
        await expect(sheet).toBeHidden();
        await tapForTheControls(page);
        await expectHeight(await openSettings(page), MEDIUM);
      });

      test("reopens at medium after a downward flick from either drag zone", async ({
        page,
      }) => {
        for (const selector of ["[data-sheet-handle]", "[data-sheet-drag]"]) {
          const sheet = await openSettings(page);
          const finger = await dragFrom(page, sheet.locator(selector), 330);
          await finger.release();
          await expect(sheet).toBeHidden();
          await tapForTheControls(page);
        }
        await expectHeight(await openSettings(page), MEDIUM);
      });

      test("continues a mouse drag that crosses the sheet edge in a single move", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        const sheet = await openSettings(page);
        const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
        const x = handle.x + handle.width / 2;
        const y = handle.y + handle.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 180);
        await page.mouse.up();
        await page.mouse.move(x, y + 80);
        await expectHeight(sheet, HIGH);
      });

      test("blocks touch moves on its drag zones only, so its list scrolls without waiting", async ({
        page,
      }) => {
        await openSettings(page);
        const session = await page.context().newCDPSession(page);
        async function blockingTouchMoves(selector: string): Promise<number> {
          const { result } = await session.send("Runtime.evaluate", {
            expression: `document.querySelector(${JSON.stringify(selector)})`,
          });
          if (result.objectId === undefined) {
            throw new Error(`nothing matches ${selector}`);
          }
          const { listeners } = await session.send(
            "DOMDebugger.getEventListeners",
            { objectId: result.objectId },
          );
          return listeners.filter(
            (listener) => listener.type === "touchmove" && !listener.passive,
          ).length;
        }

        const sheet = "[role=dialog][data-dialog-content]";
        expect(await blockingTouchMoves(sheet)).toBe(0);
        expect(await blockingTouchMoves(`${sheet} [data-sheet-handle]`)).toBe(
          1,
        );
        expect(await blockingTouchMoves(`${sheet} [data-sheet-drag]`)).toBe(1);
        await session.detach();
      });

      test("expands on a handle tap that wavers within the touch slop", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
        const tap = await devToolsFinger(
          page,
          { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
          { steps: 1 },
        );
        await tap.to(0, 3);
        await tap.release();
        await expectHeight(sheet, HIGH);
      });

      test("previews a setting and consumes a trusted tap over the forward zone", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await expectHeight(sheet, MEDIUM);
        await sheet
          .getByRole("radiogroup", { name: "Background" })
          .getByRole("radio", { name: "White" })
          .tap();
        await expect(page.locator("main")).toHaveCSS(
          "background-color",
          await tokenColour(page, "--reader-white"),
        );

        const zone = page.locator(
          '[data-tap-zones] button[aria-label="Next page"]',
        );
        const box = await boxOf(zone);
        const x = box.x + box.width / 2;
        const y = (await boxOf(sheet)).y - 24;
        expect(y).toBeGreaterThan(box.y);
        expect(y).toBeLessThan(box.y + box.height);
        await page.touchscreen.tap(x, y);
        await expect(sheet).toBeHidden();
        await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
        await showControls(page).tap();
        const activePage = page.getByRole("slider", { name: "Page" });
        await expect(activePage).toHaveAttribute("aria-valuetext", /^Page 14 /);

        await zone.tap();
        await expect(activePage).toHaveAttribute("aria-valuetext", /^Page 15 /);
      });

      test("cancels the Back preview to the same stop and commits Back without leaving the reader", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await expectHeight(sheet, MEDIUM);
        const rest = await boxOf(sheet);
        await backSwipes.send(started(), moved(BACK_PROGRESS));
        await expect
          .poll(async () => (await boxOf(sheet)).width)
          .toBeLessThan(rest.width);
        await backSwipes.send({ kind: "cancelled" });
        await expectHeight(sheet, MEDIUM);
        await expect
          .poll(async () => (await boxOf(sheet)).width)
          .toBeCloseTo(rest.width, 0);

        await backSwipes.send(started(), moved(BACK_PROGRESS));
        await backSwipes.send({
          kind: "released",
          progress: BACK_PROGRESS,
          velocity: null,
        });
        await page.goBack();
        await expect(sheet).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
      });

      test("uses one native Back channel across repeated openings", async ({
        page,
      }) => {
        for (let opening = 0; opening < 4; opening += 1) {
          const sheet = await openSettings(page);
          await backSwipes.send(started(), moved(BACK_PROGRESS));
          await expect(sheet).toHaveAttribute("data-back", "held");
          await backSwipes.send({ kind: "cancelled" });
          await expect(sheet).not.toHaveAttribute("data-back", "held");
          await page.keyboard.press("Escape");
          await expect(sheet).toBeHidden();
          await tapForTheControls(page);
        }
        expect(backSwipes.watchers).toBe(1);
      });
    });
  });

  test.describe("Android long-strip reading", () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android touch and Back");
    });
    test.use({ backend: tallStripBackend(backend) });

    test("clears a cancelled Back preview across compact and wide layouts", async ({
      page,
    }) => {
      await openLongStrip(page);
      const sheet = await openSettings(page);
      await backSwipes.send(started(), moved(BACK_PROGRESS));
      await expect(sheet).toHaveAttribute("data-back", "held");

      await page.setViewportSize({ width: 700, height: 390 });
      await backSwipes.send({ kind: "cancelled" });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(sheet).not.toHaveAttribute("data-back", /./);

      await expectHeight(sheet, MEDIUM);
      const finger = await dragFrom(
        page,
        sheet.locator("[data-sheet-handle]"),
        -170,
      );
      await finger.release();
      await expectHeight(sheet, HIGH);
    });

    test("preserves the strip position when dismissed and can expand after reopening", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLongStrip(page);
      const strip = page.locator("[data-strip]");
      await strip.evaluate((node) => {
        node.scrollTop = 650;
      });
      const position = await strip.evaluate((node) => node.scrollTop);
      expect(position).toBeGreaterThan(0);

      const sheet = await openSettings(page, tapUnlabelled);
      await expectHeight(sheet, MEDIUM);
      const upZone = page.locator(
        '[data-tap-zones] button[aria-label="Scroll up"]',
      );
      const zone = await boxOf(upZone);
      const x = zone.x + zone.width / 2;
      const y = zone.y + 24;
      expect(y).toBeLessThan((await boxOf(sheet)).y);
      await page.touchscreen.tap(x, y);
      await expect(sheet).toBeHidden();
      await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
      expect(await strip.evaluate((node) => node.scrollTop)).toBe(position);

      await page.touchscreen.tap(x, y);
      await expect
        .poll(() => strip.evaluate((node) => node.scrollTop))
        .toBeLessThan(position);

      await page.getByRole("button", { name: "Show the controls" }).tap();
      await expectHeight(await openSettings(page), MEDIUM);
      const finger = await dragFrom(
        page,
        sheet.locator("[data-sheet-handle]"),
        -170,
      );
      await finger.release();
      await expectHeight(sheet, HIGH);
    });

    test("dismisses on a tap over the controls zone and keeps reading controls hidden", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLongStrip(page);
      const strip = page.locator("[data-strip]");
      await strip.evaluate((node) => {
        node.scrollTop = 650;
      });
      const position = await strip.evaluate((node) => node.scrollTop);

      const sheet = await openSettings(page, tapUnlabelled);
      await expectHeight(sheet, MEDIUM);
      const zone = await boxOf(
        page.getByRole("button", {
          name: /the controls$/,
          includeHidden: true,
        }),
      );
      const y = (zone.y + (await boxOf(sheet)).y) / 2;
      expect(y).toBeGreaterThan(zone.y);
      await page.touchscreen.tap(zone.x + zone.width / 2, y);
      await expect(sheet).toBeHidden();
      await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
      await expect(showControls(page)).toBeVisible();
      expect(await strip.evaluate((node) => node.scrollTop)).toBe(position);
    });

    test("can expand with the keyboard and touch-scroll at the largest text size on a short screen with reduced motion", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openLongStrip(page);
      const sheet = await openSettings(page);
      await page.setViewportSize({ width: 568, height: 320 });
      const header = sheet.locator("[data-sheet-drag]");
      await expect
        .poll(async () => {
          const box = await boxOf(header);
          return viewportOf(page).height - box.y - box.height - 24;
        })
        .toBeCloseTo(FIRST_ROW, 0);
      const expand = sheet.getByRole("button", {
        name: "Expand",
        exact: true,
      });
      await expand.focus();
      await page.keyboard.press("Enter");
      await expect(
        sheet.getByRole("button", { name: "Collapse", exact: true }),
      ).toBeFocused();
      await expectHeight(sheet, HIGH);
      expect(await sheet.evaluate((node) => node.getAnimations().length)).toBe(
        0,
      );

      const scroller = sheet.locator("[data-reader-settings]");
      const body = await boxOf(scroller);
      const finger = await devToolsFinger(
        page,
        { x: body.x + 12, y: body.y + body.height - 18 },
        { steps: 5 },
      );
      await finger.to(0, -body.height / 2);
      await finger.release();
      await expect
        .poll(() => scroller.evaluate((node) => node.scrollTop))
        .toBeGreaterThan(0);

      const last = sheet.getByRole("slider", { name: "Brightness" });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
      await expectHeight(sheet, HIGH);
    });
  });
});
