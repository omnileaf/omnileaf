import type { Locator, Page } from "@playwright/test";

import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
  tokenColour,
  zoomTextLikeAndroid,
} from "./fixtures.ts";
import {
  BOOK_ID,
  openLongStrip,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import { devToolsFinger } from "./touch-finger.ts";

const FULL_TOP = 112;
const PAGED_TOP = 216;
const STRIP_TOP = 392;
const BACK_PROGRESS = 0.7;
const DOUBLE_TAP_WINDOW_MS = 310;
const backSwipes = new BackSwipes();
const backend = { ...DEFAULT_BACKEND, watchBackSwipes: backSwipes.watch };

function settingsButton(page: Page): Locator {
  return page.getByRole("button", { name: "Reading settings", exact: true });
}

function settingsSheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Reading settings" });
}

async function openSettings(page: Page): Promise<Locator> {
  await page.evaluate(() => {
    document.documentElement.style.setProperty("--system-inset-top", "24px");
    document.documentElement.style.setProperty("--system-inset-bottom", "24px");
  });
  await settingsButton(page).tap();
  const sheet = settingsSheet(page);
  await expect(sheet).toBeVisible();
  await settle(sheet);
  return sheet;
}

async function expectTop(sheet: Locator, top: number): Promise<void> {
  await expect.poll(async () => (await boxOf(sheet)).y).toBeCloseTo(top, 0);
}

async function dragHandle(page: Page, sheet: Locator, distance: number) {
  const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
  const finger = await devToolsFinger(
    page,
    { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
    { steps: 4 },
  );
  await finger.to(0, distance);
  return finger;
}

test.describe(
  "the two-stop Android Reading settings sheet",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the compact Android reader");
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

      test("follows a touch upward before release, settles fully, and closes on a pull down", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await expectTop(sheet, PAGED_TOP);

        const up = await dragHandle(page, sheet, -64);
        await expectTop(sheet, PAGED_TOP - 64);
        await up.release();
        await expectTop(sheet, FULL_TOP);

        const down = await dragHandle(page, sheet, 235);
        await expectTop(sheet, FULL_TOP + 235);
        await down.release();
        await expect(sheet).toBeHidden();
        await expect(settingsButton(page)).toBeFocused();
        await expectTop(await openSettings(page), PAGED_TOP);
        const closeFromPeek = await dragHandle(page, sheet, 180);
        await expectTop(sheet, PAGED_TOP + 180);
        await closeFromPeek.release();
        await expect(sheet).toBeHidden();
      });

      test("reopens on a tap right after a flick closes it from either drag zone", async ({
        page,
      }) => {
        for (const zone of ["[data-sheet-handle]", "[data-sheet-drag]"]) {
          const sheet = await openSettings(page);
          const box = await boxOf(sheet.locator(zone));
          const flick = await devToolsFinger(
            page,
            { x: box.x + box.width / 2, y: box.y + box.height / 2 },
            { steps: 4 },
          );
          await flick.to(0, 560);
          await flick.release();
          await expect(sheet).toBeHidden();
          await expect(settingsButton(page)).toBeFocused();
          await expectTop(await openSettings(page), PAGED_TOP);
          await page.keyboard.press("Escape");
          await expect(sheet).toBeHidden();
        }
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
        await expectTop(sheet, FULL_TOP);
      });

      test("owns a mouse drag that crosses the sheet edge in a single move", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        const sheet = await openSettings(page);
        const handle = await boxOf(sheet.locator("[data-sheet-handle]"));
        const x = handle.x + handle.width / 2;
        const y = handle.y + handle.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, PAGED_TOP - 64);
        await page.mouse.up();
        await page.mouse.move(x, PAGED_TOP + 80);
        await framesPassed(page);
        expect((await boxOf(sheet)).y).toBeCloseTo(FULL_TOP, 0);
      });

      test("previews a setting and consumes a trusted tap over the forward zone", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await expectTop(sheet, PAGED_TOP);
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
        const y = PAGED_TOP - 24;
        expect(y).toBeGreaterThan(box.y);
        expect(y).toBeLessThan(box.y + box.height);
        const activePage = page.getByRole("slider", { name: "Page" });
        const tap = await devToolsFinger(page, { x, y }, { steps: 1 });
        await expectTop(sheet, PAGED_TOP);
        await tap.release();
        await expect(sheet).toBeHidden();
        await expect(activePage).toHaveAttribute("aria-valuetext", /^Page 14 /);
        await expect(settingsButton(page)).toBeFocused();

        await openSettings(page);
        await page.clock.install();
        await page.touchscreen.tap(195, y);
        await page.clock.runFor(DOUBLE_TAP_WINDOW_MS + 1);
        await expect(sheet).toBeHidden();
        await expect(
          page.getByRole("button", { name: "Hide the controls" }),
        ).toBeVisible();
        await expect(activePage).toHaveAttribute("aria-valuetext", /^Page 14 /);
        await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);

        await page.touchscreen.tap(x, y);
        await expect(activePage).toHaveAttribute("aria-valuetext", /^Page 15 /);
      });

      test("cancels the Back preview to the same stop and commits Back without leaving the reader", async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await expectTop(sheet, PAGED_TOP);
        const rest = await boxOf(sheet);
        await backSwipes.send(started(), moved(BACK_PROGRESS));
        await expect
          .poll(async () => (await boxOf(sheet)).width)
          .toBeLessThan(rest.width);
        await backSwipes.send({ kind: "cancelled" });
        await expectTop(sheet, PAGED_TOP);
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
        await expect(settingsButton(page)).toBeFocused();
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
          await expect(settingsButton(page)).toBeFocused();
        }
        expect(backSwipes.watchers).toBe(1);
      });
    });

    test.describe("long-strip reading", () => {
      test.use({ backend: tallStripBackend(backend) });

      test("clears a cancelled Back preview across compact and wide layouts", async ({
        page,
      }) => {
        await openLongStrip(page);
        const sheet = await openSettings(page);
        await backSwipes.send(started(), moved(BACK_PROGRESS));
        await expect(sheet).toHaveAttribute("data-back", "held");

        await page.setViewportSize({ width: 700, height: 390 });
        await expect(sheet.locator("[data-sheet-handle]")).toHaveAttribute(
          "aria-hidden",
          "true",
        );
        await backSwipes.send({ kind: "cancelled" });
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(sheet).not.toHaveAttribute("data-back", /./);

        await expectTop(sheet, STRIP_TOP);
        const finger = await dragHandle(page, sheet, -100);
        await finger.release();
        await expectTop(sheet, FULL_TOP);
      });

      test("opens at the strip stop, consumes a tap and can expand after reopening", async ({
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

        const sheet = await openSettings(page);
        await expectTop(sheet, STRIP_TOP);
        const upZone = page.locator(
          '[data-tap-zones] button[aria-label="Scroll up"]',
        );
        const zone = await boxOf(upZone);
        const x = zone.x + zone.width / 2;
        const y = zone.y + zone.height / 2;
        expect(y).toBeLessThan((await boxOf(sheet)).y);
        await page.touchscreen.tap(x, y);
        await expect(sheet).toBeHidden();
        await expect(settingsButton(page)).toBeFocused();
        await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
        expect(await strip.evaluate((node) => node.scrollTop)).toBe(position);

        await page.touchscreen.tap(x, y);
        await expect
          .poll(() => strip.evaluate((node) => node.scrollTop))
          .toBeLessThan(position);

        await page.getByRole("button", { name: "Show the controls" }).tap();
        await expectTop(await openSettings(page), STRIP_TOP);
        const finger = await dragHandle(page, sheet, -170);
        await expectTop(sheet, STRIP_TOP - 170);
        await finger.release();
        await expectTop(sheet, FULL_TOP);
      });

      test("dismisses on a tap over the controls zone without toggling the controls or scrolling", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openLongStrip(page);
        const strip = page.locator("[data-strip]");
        await strip.evaluate((node) => {
          node.scrollTop = 650;
        });
        const position = await strip.evaluate((node) => node.scrollTop);

        const sheet = await openSettings(page);
        await expectTop(sheet, STRIP_TOP);
        const hideControls = page.getByRole("button", {
          name: "Hide the controls",
        });
        const zone = await boxOf(hideControls);
        const y = (zone.y + STRIP_TOP) / 2;
        expect(y).toBeGreaterThan(zone.y);
        await page.touchscreen.tap(zone.x + zone.width / 2, y);
        await expect(sheet).toBeHidden();
        await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
        await expect(hideControls).toBeVisible();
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
        const expectedFullHeight = 320 * 0.85;
        await expect
          .poll(async () => (await boxOf(sheet)).height)
          .toBeLessThan(expectedFullHeight);
        const peekHeight = (await boxOf(sheet)).height;
        const expand = sheet.getByRole("button", {
          name: "Expand",
          exact: true,
        });
        await expand.focus();
        await page.keyboard.press("Enter");
        await expect(
          sheet.getByRole("button", { name: "Close", exact: true }),
        ).toBeFocused();
        const fullHeight = (await boxOf(sheet)).height;
        expect(fullHeight).toBeGreaterThan(peekHeight);
        expect(fullHeight).toBeCloseTo(expectedFullHeight, 0);
        expect(
          await sheet.evaluate((node) => node.getAnimations().length),
        ).toBe(0);

        const scroller = sheet
          .getByRole("region", { name: "Reading" })
          .locator("../..");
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

        const last = sheet.getByRole("switch", { name: "Skip Up next" });
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport({ ratio: 1 });
      });

      test("offers Close as soon as the stops coincide and updates after the viewport or text size changes", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openLongStrip(page);
        await page.setViewportSize({ width: 568, height: 200 });
        const sheet = await openSettings(page);
        const close = sheet.getByRole("button", { name: "Close", exact: true });
        const expand = sheet.getByRole("button", {
          name: "Expand",
          exact: true,
        });
        expect((await boxOf(sheet)).height).toBeCloseTo(170, 0);
        await expect(close).toBeVisible();

        await page.setViewportSize({ width: 568, height: 250 });
        await expect(expand).toBeVisible();
        await zoomTextLikeAndroid(page, LARGEST_TEXT_SCALE);
        await expect(close).toBeVisible();
        await zoomTextLikeAndroid(page, 1);
        await expect(expand).toBeVisible();
        await page.setViewportSize({ width: 568, height: 200 });
        await expect(close).toBeVisible();
        await close.press("Enter");
        await expect(sheet).toBeHidden();
      });
    });
  },
);
