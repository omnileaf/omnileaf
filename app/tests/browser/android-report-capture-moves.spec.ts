import type { Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import { CommandFailure } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { openWithReaderCode } from "./reader-code.ts";
import {
  arriveToCapture,
  reportCaptureControls,
  takeReportPicture,
} from "./report-picture.ts";
import {
  sampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";

const REPORT = /\/settings\/about\/report$/u;
const ABOUT = "/settings/about";
const EMAIL = "reader@example.org";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
/** Long enough for a move that would still land to have landed. */
const AFTER_THE_MOVE_MS = 1_500;

let captured: string[];
let discarded: string[];
let creatorGate: Promise<boolean> | undefined;
let reportGate: Promise<void> | undefined;

const sample = sampleLibraryOn("android");

interface HeldMove {
  release(): void;
  fail(): void;
}

/** Holds back the creator page's books, which its page waits for before it shows, until the test lets them through or fails them. */
function holdTheCreatorPage(): HeldMove {
  let answer: (isAnswered: boolean) => void = () => undefined;
  creatorGate = new Promise<boolean>((resolve) => {
    answer = resolve;
  });
  return {
    release: () => {
      answer(true);
    },
    fail: () => {
      answer(false);
    },
  };
}

/** Holds back the code of every screen not loaded yet, as a slow phone or a slow first load does, until the test lets it through or fails it. */
async function holdNewScreens(page: Page): Promise<HeldMove> {
  let letThrough: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    letThrough = resolve;
  });
  let fails = false;
  await page.route("**/_app/immutable/nodes/**", async (route) => {
    await gate;
    await (fails ? route.abort() : route.fallback());
  });
  return {
    release: () => {
      letThrough();
    },
    fail: () => {
      fails = true;
      letThrough();
    },
  };
}

const TAP_LET_THROUGH = "test:tap-let-through";

/** Holds back what the next tap starts, as a busy phone does between a link's tap and the move it makes, until the test lets it through. */
async function holdTheNextTap(page: Page): Promise<() => Promise<void>> {
  await page.evaluate((letThrough) => {
    const frame = window.requestAnimationFrame.bind(window);
    const timer = window.setTimeout.bind(window);
    const held: (() => void)[] = [];
    window.addEventListener(
      "click",
      () => {
        window.requestAnimationFrame = (run) => held.push(() => frame(run));
        window.setTimeout = ((run: () => void, ms?: number) =>
          held.push(() => timer(run, ms))) as typeof window.setTimeout;
        timer(() => {
          window.requestAnimationFrame = frame;
          window.setTimeout = timer;
        });
      },
      { capture: true, once: true },
    );
    window.addEventListener(
      letThrough,
      () => {
        for (const start of held) {
          start();
        }
      },
      { once: true },
    );
  }, TAP_LET_THROUGH);
  return () =>
    page.evaluate((letThrough) => {
      window.dispatchEvent(new Event(letThrough));
    }, TAP_LET_THROUGH);
}

function captureButton(page: Page) {
  return reportCaptureControls(page).getByRole("button", {
    name: english.report_capture,
  });
}

async function openReportWithADraft(
  page: Page,
  withAPicture: boolean,
): Promise<void> {
  await openWithReaderCode(page, ABOUT);
  await page
    .getByRole("link", {
      name: new RegExp(`^${english.about_report_problem}`, "u"),
    })
    .click();
  await expect(page).toHaveURL(REPORT);
  await page
    .getByRole("textbox", { name: english.report_reply_email })
    .fill(EMAIL);
  if (withAPicture) {
    await page
      .getByRole("button", { name: english.report_screenshot_add })
      .click();
    await arriveToCapture(page, /\/$/u);
    await page.locator('main a[href^="/series/"]').first().click();
    await page.locator('main a[href^="/creator/"]').first().click();
    await expect(page).toHaveURL(/\/creator\//u);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settleOnceAnswered(page);
    const check = await takeReportPicture(page);
    await check
      .getByRole("button", { name: english.report_screenshot_use })
      .click();
    await expect(page).toHaveURL(REPORT);
  }
}

async function expectTheDraftWhole(
  page: Page,
  earlier: string | undefined,
): Promise<void> {
  await expect(page).toHaveURL(REPORT);
  await expect(reportCaptureControls(page)).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: english.report_reply_email }),
  ).toHaveValue(EMAIL);
  const include = page.getByRole("switch", {
    name: english.report_screenshot_include,
  });
  if (earlier === undefined) {
    await expect(include).toHaveCount(0);
  } else {
    await expect(include).toBeChecked();
    await expect(
      page.getByRole("button", { name: english.report_screenshot_preview }),
    ).toBeVisible();
    expect(discarded).not.toContain(earlier);
  }
  await expect(
    page.getByRole("dialog", { name: english.report_screenshot_check }),
  ).toHaveCount(0);
}

/** Lets the held move through and checks it no longer takes the person anywhere. */
async function releaseAndStay(page: Page, held: HeldMove): Promise<void> {
  held.release();
  await page.waitForTimeout(AFTER_THE_MOVE_MS);
  await expect(page).toHaveURL(REPORT);
}

test.describe(
  "Android report capturing while the move off the report is still pending",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...sample,
        shownProblemReport: async () => {
          await reportGate;
          return sample.shownProblemReport();
        },
        creatorSeries: async (creator) => {
          if (creatorGate !== undefined && !(await creatorGate)) {
            throw new CommandFailure({
              code: "internal",
              message: "the creator's books could not be read",
            });
          }
          return sample.creatorSeries(creator);
        },
        captureProblemReportScreenshot: (id) => {
          captured.push(id);
          return PNG;
        },
        discardProblemReportScreenshot: (id) => {
          discarded.push(id);
          return null;
        },
      },
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      await serveSampleArt(page);
      await page.addInitScript(() => {
        window.localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
      captured = [];
      discarded = [];
      creatorGate = undefined;
      reportGate = undefined;
    });

    for (const [start, withAPicture] of [
      [english.report_screenshot_add, false],
      [english.report_screenshot_retake, true],
    ] as const) {
      test.describe(`after ${start}`, () => {
        const firstScreen = withAPicture ? /\/creator\//u : /\/$/u;
        async function startHeld(page: Page): Promise<{
          held: HeldMove;
          earlier: string | undefined;
        }> {
          await openReportWithADraft(page, withAPicture);
          const earlier = captured.at(-1);
          const held = withAPicture
            ? holdTheCreatorPage()
            : await holdNewScreens(page);
          await page.getByRole("button", { name: start }).click();
          await expect(captureButton(page)).toBeVisible();
          return { held, earlier };
        }

        test("shows Capture unavailable and busy until the move lands, then enables it in place", async ({
          page,
        }) => {
          const { held } = await startHeld(page);
          const pending = {
            disabled: await captureButton(page).getAttribute("aria-disabled"),
            busy: await reportCaptureControls(page).getAttribute("aria-busy"),
            box: await captureButton(page).boundingBox(),
          };

          held.release();
          await expect(page).toHaveURL(firstScreen);
          await expect(captureButton(page)).not.toHaveAttribute(
            "aria-disabled",
          );

          expect(pending).toEqual({
            disabled: "true",
            busy: "true",
            box: await captureButton(page).boundingBox(),
          });
          await expect(reportCaptureControls(page)).not.toHaveAttribute(
            "aria-busy",
          );
        });

        test("refuses a Capture pressed before the move lands, keeps capturing, then takes the picture once it has", async ({
          page,
        }) => {
          const { held } = await startHeld(page);

          await captureButton(page).click({ force: true });

          await expect(
            page
              .locator("[data-notice-region]")
              .getByText(english.report_capture_started, { exact: true }),
          ).toBeVisible();
          expect(captured.length).toBe(withAPicture ? 1 : 0);
          await expect(reportCaptureControls(page)).toBeVisible();
          await page
            .locator("[data-notice-region]")
            .getByRole("button", { name: english.notice_dismiss })
            .click();
          await expect(
            page
              .locator("[data-notice-region]")
              .getByText(english.report_capture_started, { exact: true }),
          ).toHaveCount(0);
          held.release();
          await arriveToCapture(page, firstScreen);
          const check = await takeReportPicture(page);
          await check
            .getByRole("button", { name: english.report_screenshot_use })
            .click();
          await expectTheDraftWhole(page, captured.at(-1));
        });

        test("Cancel before the move lands returns to the report with the draft whole", async ({
          page,
        }) => {
          const { held, earlier } = await startHeld(page);

          await reportCaptureControls(page)
            .getByRole("button", { name: english.report_screenshot_cancel })
            .click();

          await expectTheDraftWhole(page, earlier);
          await releaseAndStay(page, held);
          await expectTheDraftWhole(page, earlier);
        });

        test("Back before the move lands returns to the report with the draft whole", async ({
          page,
        }) => {
          const { held, earlier } = await startHeld(page);

          await page.goBack();

          await expectTheDraftWhole(page, earlier);
          await releaseAndStay(page, held);
          await expectTheDraftWhole(page, earlier);
        });

        test("going to the background before the move lands returns to the report with the draft whole", async ({
          page,
        }) => {
          const { held, earlier } = await startHeld(page);

          await page.evaluate(() => {
            Object.defineProperty(document, "hidden", {
              configurable: true,
              value: true,
            });
            document.dispatchEvent(new Event("visibilitychange"));
          });

          await expectTheDraftWhole(page, earlier);
          await releaseAndStay(page, held);
          await expectTheDraftWhole(page, earlier);
        });

        test("a move that fails leaves Cancel to bring the draft back whole", async ({
          page,
        }) => {
          const { held, earlier } = await startHeld(page);

          held.fail();
          await expect(reportCaptureControls(page)).toBeVisible();
          await reportCaptureControls(page)
            .getByRole("button", { name: english.report_screenshot_cancel })
            .click();

          await expectTheDraftWhole(page, earlier);
        });
      });
    }

    function tab(page: Page, name: string) {
      return page
        .getByRole("navigation", { name: english.navigation_label })
        .getByRole("link", { name });
    }

    test("keeps capturing on the tab tapped while the move is pending", async ({
      page,
    }) => {
      await openWithReaderCode(page, "/settings");
      await page
        .getByRole("link", { name: new RegExp(`^${english.about_title}`, "u") })
        .click();
      await page
        .getByRole("link", {
          name: new RegExp(`^${english.about_report_problem}`, "u"),
        })
        .click();
      await page
        .getByRole("textbox", { name: english.report_reply_email })
        .fill(EMAIL);
      const held = await holdNewScreens(page);
      await page
        .getByRole("button", { name: english.report_screenshot_add })
        .click();
      await expect(captureButton(page)).toBeVisible();

      await tab(page, "Settings").click();
      await arriveToCapture(page, /\/settings$/u);
      held.release();
      await page.waitForTimeout(AFTER_THE_MOVE_MS);

      await expect(page).toHaveURL(/\/settings$/u);
      await reportCaptureControls(page)
        .getByRole("button", { name: english.report_screenshot_cancel })
        .click();
      await expectTheDraftWhole(page, undefined);
    });

    /** Cancels a capture with a draft and holds the report on the way back, until the returned function answers it. */
    async function cancelTowardsAHeldReport(page: Page): Promise<() => void> {
      await page.goto("/settings/about/report");
      await page
        .getByRole("textbox", { name: english.report_reply_email })
        .fill(EMAIL);
      await page
        .getByRole("button", { name: english.report_screenshot_add })
        .click();
      await arriveToCapture(page, /\/$/u);
      let answerTheReport: () => void = () => undefined;
      reportGate = new Promise<void>((resolve) => {
        answerTheReport = resolve;
      });

      await reportCaptureControls(page)
        .getByRole("button", { name: english.report_screenshot_cancel })
        .click();
      await expect(page).toHaveURL(/\/settings\/about$/u);
      return () => {
        answerTheReport();
      };
    }

    async function openTheReportFromSettings(page: Page): Promise<void> {
      await tab(page, "Settings").click();
      await page
        .getByRole("link", {
          name: new RegExp(`^${english.about_title}`, "u"),
        })
        .click();
      await page
        .getByRole("link", {
          name: new RegExp(`^${english.about_report_problem}`, "u"),
        })
        .click();
    }

    test("keeps the draft for Report a problem when the way back is cut short", async ({
      page,
    }) => {
      const answerTheReport = await cancelTowardsAHeldReport(page);

      await tab(page, "Library").click();
      answerTheReport();
      await expect(reportCaptureControls(page)).toHaveCount(0);
      await page.waitForTimeout(AFTER_THE_MOVE_MS);
      await expect(page).not.toHaveURL(REPORT);

      await openTheReportFromSettings(page);
      await expectTheDraftWhole(page, undefined);
    });

    test("moves and keeps the draft when the report is answered before the frame after the tap that leaves it", async ({
      page,
    }) => {
      const answerTheReport = await cancelTowardsAHeldReport(page);
      const letTheTapThrough = await holdTheNextTap(page);

      await tab(page, "Library").click();
      answerTheReport();
      await expect(page).toHaveURL(/\/$/u);
      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
      await letTheTapThrough();
      await page.waitForTimeout(AFTER_THE_MOVE_MS);
      await expect(page).toHaveURL(/\/$/u);

      await openTheReportFromSettings(page);
      await expectTheDraftWhole(page, undefined);
    });

    test("lets the draft go when a tap leaves the report once it is shown", async ({
      page,
    }) => {
      const answerTheReport = await cancelTowardsAHeldReport(page);
      answerTheReport();
      await expectTheDraftWhole(page, undefined);

      await tab(page, "Library").click();
      await expect(page).toHaveURL(/\/$/u);

      await openTheReportFromSettings(page);
      await expect(
        page.getByRole("textbox", { name: english.report_reply_email }),
      ).toHaveValue("");
    });
  },
);
