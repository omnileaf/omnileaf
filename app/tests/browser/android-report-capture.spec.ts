import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };
import type { FakeBackend } from "./fake-backend.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { holdScriptedAnimations } from "./held-animations.ts";
import { reportCaptureControls, takeReportPicture } from "./report-picture.ts";
import { targetsTooSmall } from "./target-sizes.ts";
import { devToolsFinger, twoFingersOn } from "./touch-finger.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import {
  sampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";

const REPORT = "/settings/about/report";
const REPLY_EMAIL = "Email for a reply (optional)";
/** A blank 390 by 844 picture, the shape of the phone it was taken on. */
const PREVIEW_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAYYAAANMAQAAAABwFzezAAAAmElEQVR42u3LMREAAAgEILV/ZU8z/A47fZXZqZRhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGIZhGJkHOzUIlKoY0WoAAAAASUVORK5CYII=";
const FAILED = "Couldn’t take a screenshot. Try again.";
const CHANGING = "The screen was still changing. Try again.";
const TYPED = "Lighthouse Keeper";

let captured: string[];
let discarded: string[];
let saved: (string | null)[];
let engine: boolean[];
let reportsGathered: number;
let refuseMask: boolean;
let refuseCapture: boolean;
let holdCapture: boolean;
let withholdRefresh: boolean;
let holdPicker: boolean;
let answerPicker: () => void;
let finishCapture: () => void;
let shownPage: Page | undefined;

let shown: Awaited<ReturnType<FakeBackend["problemReport"]>> | null;

function captureBackend(): FakeBackend {
  const sample = sampleLibraryOn("android");
  return {
    ...sample,
    setScreenshotMode: (on) => {
      engine.push(on);
      if (on && refuseMask) {
        throw new CommandFailure({ code: "internal", message: "mask failed" });
      }
      const told = sample.setScreenshotMode(on);
      const page = shownPage;
      if (page !== undefined && engine.at(-2) !== on && !withholdRefresh) {
        setTimeout(() => {
          void emitFakeEvent(page, "library-changed").catch(() => undefined);
        }, 0);
      }
      return told;
    },
    problemReport: async () => {
      reportsGathered += 1;
      const gathered = {
        ...(await sample.problemReport()),
        code: `R-TEST-${String(reportsGathered)}`,
      };
      shown = gathered;
      return gathered;
    },
    shownProblemReport: () => shown,
    addLibraryFolder: async (kept, linkedBefore) => {
      if (holdPicker) {
        await new Promise<void>((resolve) => {
          answerPicker = resolve;
        });
      }
      return sample.addLibraryFolder(kept, linkedBefore);
    },
    captureProblemReportScreenshot: async (id) => {
      captured.push(id);
      if (refuseCapture) {
        throw new CommandFailure({ code: "internal", message: "refused" });
      }
      if (holdCapture) {
        await new Promise<void>((resolve) => {
          finishCapture = resolve;
        });
      }
      return PREVIEW_PNG;
    },
    discardProblemReportScreenshot: (id) => {
      discarded.push(id);
      return null;
    },
    saveProblemReport: () => {
      saved.push(null);
      return {
        place: { kind: "folder", folder: "Downloads" },
        file: "report.txt",
      };
    },
    saveProblemReportWithScreenshot: (_today, id) => {
      saved.push(id);
      return {
        place: { kind: "folder", folder: "Downloads" },
        file: "report.zip",
      };
    },
  };
}

function startAfresh(page: Page): void {
  shownPage = page;
  captured = [];
  discarded = [];
  saved = [];
  engine = [];
  reportsGathered = 0;
  shown = null;
  refuseMask = false;
  refuseCapture = false;
  holdCapture = false;
  withholdRefresh = false;
  holdPicker = false;
  answerPicker = () => undefined;
  finishCapture = () => undefined;
}

/** Scrolls the page until `target` sits under `cover`, as a slower runner's layout leaves the report's last rows under a warning, and says whether a tap there would reach the cover. */
async function scrollUnder(
  page: Page,
  target: Locator,
  cover: Locator,
): Promise<boolean> {
  const targetBox = await target.boundingBox();
  const coverBox = await cover.boundingBox();
  if (targetBox === null || coverBox === null) {
    return false;
  }
  const by =
    targetBox.y + targetBox.height / 2 - (coverBox.y + coverBox.height / 2);
  await page.locator("main").evaluate((main, dy) => {
    main.scrollBy(0, dy);
  }, by);
  const box = await target.boundingBox();
  if (box === null) {
    return false;
  }
  return cover.evaluate(
    (element, point) =>
      element
        .closest("[data-notice-region]")
        ?.contains(document.elementFromPoint(point.x, point.y)) === true,
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
}

test.describe("Android report screenshots", { tag: "@native" }, () => {
  test.use({ backend: captureBackend() });

  test.beforeEach(({ page, platform }) => {
    test.skip(platform !== "android", "Android report screenshots");
    startAfresh(page);
  });

  function controls(page: Page): Locator {
    return page.getByRole("region", { name: "Screenshot for the report" });
  }

  function captureButton(page: Page): Locator {
    return controls(page).getByRole("button", { name: "Capture" });
  }

  async function openReport(page: Page): Promise<void> {
    await page.goto(REPORT);
    await expect(
      page.getByRole("heading", { name: "Report a problem" }),
    ).toBeVisible();
  }

  async function startCapturing(
    page: Page,
    name = "Add a screenshot",
  ): Promise<void> {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(captureButton(page)).toBeFocused();
  }

  async function openASeries(page: Page): Promise<void> {
    await page.locator('main a[href^="/series/"]').first().click();
    await expect(page).toHaveURL(/\/series\/[^/]+$/u);
  }

  async function takeAndUse(page: Page): Promise<void> {
    await startCapturing(page);
    const check = await takeReportPicture(page);
    await check.getByRole("button", { name: "Use screenshot" }).click();
  }

  test("pictures the screen the person goes to, then brings it back to check", async ({
    page,
  }) => {
    await openReport(page);
    await page
      .getByRole("textbox", { name: REPLY_EMAIL })
      .fill("reader@example.org");

    await startCapturing(page);
    await expect(page).toHaveURL(/\/$/u);
    await openASeries(page);
    await captureButton(page).click();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    const check = page.getByRole("dialog", { name: "Check screenshot" });
    await expect(
      check.getByRole("img", { name: "Taken in Screenshot mode" }),
    ).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await check.getByRole("button", { name: "Use screenshot" }).click();

    await expect(
      page.getByRole("button", { name: "Preview screenshot" }),
    ).toBeFocused();
    await expect(page.getByRole("textbox", { name: REPLY_EMAIL })).toHaveValue(
      "reader@example.org",
    );
    expect(reportsGathered).toBe(1);
    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect.poll(() => saved).toEqual([captured[0]]);
    await expect.poll(() => engine.at(-1)).toBe(false);
  });

  test("starts on the screen that was open before Settings", async ({
    page,
  }) => {
    await page.goto("/");
    await openASeries(page);
    const series = page.url();
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: /^About/u }).click();
    await page.getByRole("link", { name: /^Report a problem/u }).click();

    await startCapturing(page);

    expect(page.url()).toBe(series);
  });

  test("takes the picture in Screenshot mode, leaving out typed text, pictures, notices and its own controls", async ({
    page,
  }) => {
    holdCapture = true;
    await openReport(page);
    await startCapturing(page);
    await page.evaluate((typed) => {
      const main = document.querySelector("main");
      const field = document.createElement("input");
      field.value = typed;
      field.dataset.probe = "field";
      const echo = document.createElement("p");
      echo.textContent = `Nothing matches “${typed}”`;
      echo.dataset.probe = "echo";
      const picture = document.createElement("img");
      picture.dataset.probe = "picture";
      main?.prepend(field, echo, picture);
    }, TYPED);

    await captureButton(page).click();
    await expect.poll(() => captured.length).toBe(1);

    await expect(page.locator("body")).toHaveAttribute(
      "data-report-capture-active",
      captured[0] ?? "",
    );
    expect(engine).toEqual([true]);
    await expect(page.locator("[data-probe=field]")).toHaveCSS(
      "color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(page.locator("[data-probe=echo]")).toHaveCSS(
      "visibility",
      "hidden",
    );
    await expect(page.locator("[data-probe=picture]")).toHaveCSS(
      "visibility",
      "hidden",
    );
    await expect(
      page.locator('[aria-label="Screenshot for the report"]'),
    ).toHaveCSS("visibility", "hidden");
    await expect(page.locator("main")).toHaveCSS("transition-duration", "0s");
    const bands = await page
      .locator("dialog[data-report-capture] > div")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { y, height } = element.getBoundingClientRect();
          return [y, height];
        }),
      );
    expect(bands).toEqual([
      [0, 8],
      [836, 8],
    ]);

    finishCapture();
    await expect(
      page.getByRole("dialog", { name: "Check screenshot" }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toHaveAttribute(
      "data-report-capture-active",
      /./u,
    );
    await expect.poll(() => engine).toEqual([true, false]);
  });

  test("Cancel returns to the report with the draft and the earlier picture", async ({
    page,
  }) => {
    await openReport(page);
    await page
      .getByRole("textbox", { name: REPLY_EMAIL })
      .fill("reader@example.org");
    await takeAndUse(page);
    const earlier = captured[0];

    await startCapturing(page, "Take another");
    await controls(page).getByRole("button", { name: "Cancel" }).click();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(
      page.getByRole("button", { name: "Take another" }),
    ).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Preview screenshot" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: REPLY_EMAIL })).toHaveValue(
      "reader@example.org",
    );
    expect(discarded).not.toContain(earlier);
    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect.poll(() => saved).toEqual([earlier]);
  });

  test("Take another, then Cancel in its check, keeps the earlier picture", async ({
    page,
  }) => {
    await openReport(page);
    await takeAndUse(page);
    const earlier = captured[0];

    await startCapturing(page, "Take another");
    await captureButton(page).click();
    await page
      .getByRole("dialog", { name: "Check screenshot" })
      .getByRole("button", { name: "Cancel" })
      .click();

    await expect(
      page.getByRole("button", { name: "Take another" }),
    ).toBeFocused();
    expect(discarded).toEqual([captured[1]]);
    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect.poll(() => saved).toEqual([earlier]);
  });

  test("Back from the first screen ends capturing on the report", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(controls(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeFocused();
    expect(captured).toEqual([]);
  });

  test("Back while the picture is being taken cancels it and puts Screenshot mode back", async ({
    page,
  }) => {
    holdCapture = true;
    await openReport(page);
    await startCapturing(page);
    await captureButton(page).click();
    await expect.poll(() => captured.length).toBe(1);

    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(page.locator("body")).not.toHaveAttribute(
      "data-report-capture-active",
      /./u,
    );
    finishCapture();
    await expect.poll(() => discarded).toEqual([captured[0]]);
    await expect.poll(() => engine).toEqual([true, false]);
    await expect(
      page.getByRole("dialog", { name: "Check screenshot" }),
    ).toHaveCount(0);
  });

  test("refuses while the app's folder picker is open, and keeps capturing across the trip to it", async ({
    page,
  }) => {
    holdPicker = true;
    await openReport(page);
    await startCapturing(page);
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "/settings/library";
      document.body.append(link);
      link.click();
      link.remove();
    });
    await expect(page).toHaveURL(/\/settings\/library$/u);
    await page
      .getByRole("region", { name: "Folders" })
      .getByRole("button", { name: "Add a folder" })
      .click();
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await captureButton(page).dispatchEvent("click");

    await expect(
      page.getByText("Close what’s open, then tap Capture."),
    ).toBeVisible();
    expect(captured).toEqual([]);
    answerPicker();
    await expect(page).toHaveURL(/\/settings\/library$/u);
    await expect(captureButton(page)).toBeVisible();
  });

  test("going to the background ends capturing on the report", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    await openASeries(page);

    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(controls(page)).toHaveCount(0);
  });

  test("a capture Screenshot mode could not be turned on for comes back refused", async ({
    page,
  }) => {
    refuseMask = true;
    await openReport(page);
    await startCapturing(page);

    await captureButton(page).click();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(page.getByText(FAILED)).toBeVisible();
    expect(captured).toEqual([]);
  });

  test("a screen that never settles comes back saying it was still changing", async ({
    page,
  }) => {
    withholdRefresh = true;
    await openReport(page);
    await startCapturing(page);

    await captureButton(page).click();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expect(page.getByText(CHANGING)).toBeVisible();
    await expect(page.getByText(FAILED)).toHaveCount(0);
    expect(captured).toEqual([]);
  });

  test("a refused picture comes back with the failure and focus on Add a screenshot", async ({
    page,
  }) => {
    refuseCapture = true;
    await openReport(page);
    await startCapturing(page);

    await captureButton(page).click();

    await expect(page.getByText(FAILED)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeFocused();
    await expect.poll(() => engine.at(-1)).toBe(false);
  });

  test("leaving the picture out drops it from the report and the phone", async ({
    page,
  }) => {
    await openReport(page);
    await takeAndUse(page);

    await page.getByRole("switch", { name: "Include the screenshot" }).click();

    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeFocused();
    expect(discarded).toEqual([captured[0]]);
    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect.poll(() => saved).toEqual([null]);
  });

  test("the phone forgetting its copies clears the row", async ({ page }) => {
    await openReport(page);
    await takeAndUse(page);

    await page.evaluate(() => {
      dispatchEvent(new Event("omnileaf-report-screenshots-forgotten"));
    });

    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Include the screenshot" }),
    ).toHaveCount(0);
  });

  test("says how to capture and offers the controls at 48px", async ({
    page,
  }) => {
    await openReport(page);
    await expect(
      page.getByText(
        "Go to the screen that shows the problem, then tap Capture.",
      ),
    ).toBeVisible();

    await startCapturing(page);

    await expect(captureButton(page)).toHaveAccessibleDescription(
      "Go to the screen that shows the problem, then tap Capture. Cancel goes back to the report.",
    );
    expect(await targetsTooSmall(page)).toEqual([]);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`docks the capture bar on the navigation bar's surface with no shadow, ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openReport(page);

      await startCapturing(page);

      const drawn = await controls(page).evaluate((bar) => {
        const token = document.createElement("div");
        token.style.backgroundColor = "var(--color-native-tab-bar)";
        document.body.append(token);
        const surface = getComputedStyle(token).backgroundColor;
        token.remove();
        const navigation = document.querySelector("nav[data-app-navigation]");
        return {
          shadow: getComputedStyle(bar).boxShadow,
          surface: getComputedStyle(bar).backgroundColor,
          token: surface,
          navigationBar:
            navigation === null
              ? null
              : getComputedStyle(navigation).backgroundColor,
        };
      });
      expect(drawn).toEqual({
        shadow: "none",
        surface: drawn.token,
        token: drawn.navigationBar,
        navigationBar: drawn.token,
      });
    });
  }

  test("brings the report back from a capture without sliding a screen in", async ({
    page,
  }) => {
    await holdScriptedAnimations(page);
    await openReport(page);

    await takeAndUse(page);

    await expect(page).toHaveURL(REPORT);
    expect(
      await page
        .getByRole("main")
        .evaluate(
          (main) =>
            main
              .getAnimations()
              .filter((animation) => animation.constructor === Animation)
              .length,
        ),
    ).toBe(0);
    await expect(page.locator("[data-outgoing-screen]")).toHaveCount(0);
  });

  test("draws the taken screenshot as a 24px wide 2:3 thumbnail in the icon column, its title 56px in", async ({
    page,
  }) => {
    await openReport(page);
    await takeAndUse(page);

    const row = page
      .getByRole("listitem")
      .filter({ has: page.getByText("Screenshot", { exact: true }) });
    const rowStart = (await boxOf(row)).x;
    const thumbnail = await boxOf(
      row.getByRole("button", { name: "Preview screenshot" }).locator("img"),
    );
    const label = await boxOf(row.getByText("Screenshot", { exact: true }));

    expect([thumbnail.x - rowStart, thumbnail.width, thumbnail.height]).toEqual(
      [16, 24, 36],
    );
    expect(label.x - rowStart).toBe(56);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`edges the thumbnail 1px in Android's outline variant, not a cover's edge, ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openReport(page);
      await takeAndUse(page);

      const drawn = await page
        .getByRole("button", { name: "Preview screenshot" })
        .locator("span.border")
        .evaluate((edge) => {
          function resolved(colour: string): string {
            const token = document.createElement("div");
            token.style.color = colour;
            document.body.append(token);
            const value = getComputedStyle(token).color;
            token.remove();
            return value;
          }
          const style = getComputedStyle(edge);
          return {
            width: style.borderTopWidth,
            colour: style.borderTopColor,
            outlineVariant: resolved("var(--android-palette-separator)"),
          };
        });

      expect(drawn).toEqual({
        width: "1px",
        colour: drawn.outlineVariant,
        outlineVariant:
          colorScheme === "light" ? "rgb(171, 180, 172)" : "rgb(65, 74, 67)",
      });
    });
  }

  test("puts focus back on the thumbnail when its preview closes", async ({
    page,
  }) => {
    await openReport(page);
    await takeAndUse(page);
    const thumbnail = page.getByRole("button", { name: "Preview screenshot" });

    await thumbnail.click();
    await page.getByRole("button", { name: "Done" }).click();

    await expect(thumbnail).toBeFocused();
  });

  test("checks the picture in Android's dialog, the picture 411px tall in a dialog 599px tall", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    const check = await takeReportPicture(page);
    const picture = check.getByRole("img", {
      name: "Taken in Screenshot mode",
    });
    await settle(check);
    const dialog = await boxOf(check);
    const shown = await boxOf(picture);
    const look = await check.evaluate((element) => {
      const panel = getComputedStyle(element);
      const title = getComputedStyle(element.querySelector("h2") ?? element);
      const use = [...element.querySelectorAll("button")].find(
        (button) => button.textContent.trim() === "Use screenshot",
      );
      return {
        corners: panel.borderTopLeftRadius,
        padding: panel.padding,
        title: `${title.fontSize}/${title.lineHeight}`,
        useFill: use === undefined ? "" : getComputedStyle(use).backgroundColor,
      };
    });

    expect({
      dialog: [Math.round(dialog.width), Math.round(dialog.height)],
      picture: [Math.round(shown.width), Math.round(shown.height)],
      pictureCentred: Math.round(
        shown.x + shown.width / 2 - (dialog.x + dialog.width / 2),
      ),
      ...look,
    }).toEqual({
      dialog: [342, 599],
      picture: [190, 411],
      pictureCentred: 0,
      corners: "28px",
      padding: "24px",
      title: "24px/32px",
      useFill: "rgba(0, 0, 0, 0)",
    });
  });

  test("puts focus on the new picture without a focus edge after a finger taps Use screenshot", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    const check = await takeReportPicture(page);
    await settle(check);
    const use = await boxOf(
      check.getByRole("button", { name: "Use screenshot" }),
    );
    const finger = await devToolsFinger(
      page,
      { x: use.x + use.width / 2, y: use.y + use.height / 2 },
      { steps: 1 },
    );
    await finger.release();
    await expect(check).toHaveCount(0);

    const thumbnail = page.getByRole("button", { name: "Preview screenshot" });
    await expect(thumbnail).toBeFocused();
    expect(
      await thumbnail.evaluate((element) => ({
        focusVisible: element.matches(":focus-visible"),
        edge: getComputedStyle(element).outlineStyle,
      })),
    ).toEqual({ focusVisible: false, edge: "none" });
  });

  test("puts focus on the new picture with its focus edge after Use screenshot from the keyboard", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    const check = await takeReportPicture(page);
    await settle(check);
    await check.getByRole("button", { name: "Use screenshot" }).focus();
    await page.keyboard.press("Enter");
    await expect(check).toHaveCount(0);

    const thumbnail = page.getByRole("button", { name: "Preview screenshot" });
    await expect(thumbnail).toBeFocused();
    expect(
      await thumbnail.evaluate((element) => element.matches(":focus-visible")),
    ).toBe(true);
  });

  test("leaves the picture out after a tap near the edge of the 48px include target", async ({
    page,
  }) => {
    await openReport(page);
    await takeAndUse(page);
    const include = page.getByRole("switch", {
      name: "Include the screenshot",
    });
    await expect(page.locator("[data-dialog-overlay]")).toHaveCount(0);
    await include.scrollIntoViewIfNeeded();
    const target = await boxOf(include);

    await page.touchscreen.tap(
      target.x + target.width / 2,
      target.y + target.height / 2 - 22,
    );

    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeVisible();
  });

  test("rejects an undecodable preview", async ({ page }) => {
    await page.addInitScript(() => {
      HTMLImageElement.prototype.decode = function decode() {
        return this.src.startsWith("data:image/png;base64,")
          ? Promise.reject(new Error("cannot decode"))
          : Promise.resolve();
      };
    });
    await openReport(page);
    await startCapturing(page);

    await captureButton(page).click();

    const warning = page.locator("[data-notice-region]").getByText(FAILED);
    await expect(warning).toBeVisible();
    const save = page.getByRole("button", { name: "Save as a file" });
    await expect.poll(() => scrollUnder(page, save, warning)).toBe(true);
    await page
      .locator("[data-notice-region]")
      .getByRole("button", { name: "Dismiss" })
      .click();
    await save.click();
    await expect.poll(() => saved).toEqual([null]);
  });

  function captureByItsPlace(page: Page): Locator {
    return page.locator(
      "section[aria-label='Screenshot for the report'] button",
      { hasText: "Capture" },
    );
  }

  async function expectRefused(page: Page, sentence: string): Promise<void> {
    await captureByItsPlace(page).click();
    await expect(page.getByText(sentence)).toBeVisible();
    expect([captured, engine]).toEqual([[], []]);
    await expect(captureByItsPlace(page)).toBeVisible();
  }

  test("refuses to picture an open sheet and leaves it open", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    await page.getByRole("button", { name: /^Sort and filter/u }).click();
    const sheet = page.getByRole("dialog", { name: "Sort and filter" });
    await expect(sheet).toBeVisible();

    await expectRefused(page, "Close what’s open, then tap Capture.");

    await expect(sheet).toBeVisible();
  });

  async function editTheSeries(page: Page): Promise<Locator> {
    await openASeries(page);
    const name = await page.getByRole("heading", { level: 1 }).innerText();
    await page
      .getByRole("button", { name: `More for ${name}`, exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit details…" }).click();
    await expect(page).toHaveURL(/\/edit$/u);
    const title = page
      .getByRole("main")
      .getByRole("textbox", { name: "Title" });
    await title.fill("A title being typed");
    return title;
  }

  test("refuses to picture an open confirm dialog and leaves it open", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    await editTheSeries(page);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    const confirm = page.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    await expect(confirm).toBeVisible();

    await expectRefused(page, "Close what’s open, then tap Capture.");

    await expect(confirm).toBeVisible();
  });

  test("refuses to picture Edit details and keeps the edits", async ({
    page,
  }) => {
    await openReport(page);
    await startCapturing(page);
    const title = await editTheSeries(page);

    await expectRefused(
      page,
      "This screen can’t be captured while you’re editing.",
    );

    await expect(page).toHaveURL(/\/edit$/u);
    await expect(title).toHaveValue("A title being typed");
  });

  /** The tabs the bottom bar draws chosen and the tabs it marks as the current page. */
  function tabsShown(
    page: Page,
  ): Promise<{ chosen: string[]; current: string[] }> {
    return page.getByRole("navigation", { name: "Main" }).evaluate((bar) => {
      const tabs = [...bar.querySelectorAll<HTMLElement>("a[data-tab]")];
      const isDrawnChosen = (tab: HTMLElement): boolean => {
        const pill = tab.querySelector('[data-slot="navigation-pill"]');
        return pill !== null && getComputedStyle(pill).opacity === "1";
      };
      return {
        chosen: tabs.filter(isDrawnChosen).map((tab) => tab.dataset.tab ?? ""),
        current: tabs
          .filter((tab) => tab.getAttribute("aria-current") === "page")
          .map((tab) => tab.dataset.tab ?? ""),
      };
    });
  }

  async function expectTabChosen(page: Page, section: string): Promise<void> {
    await expect
      .poll(() => tabsShown(page))
      .toEqual({ chosen: [section], current: [section] });
  }

  test("the bottom bar chooses the page's own tab on every screen while capturing, and back on the report", async ({
    page,
  }) => {
    const bar = page.getByRole("navigation", { name: "Main" });
    await openReport(page);
    await startCapturing(page);
    await expectTabChosen(page, "library");

    await bar.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/u);
    await expectTabChosen(page, "settings");
    await page
      .getByRole("main")
      .getByRole("link", { name: /^Library/u })
      .click();
    await expect(page).toHaveURL(/\/settings\/library$/u);
    await expectTabChosen(page, "settings");
    for (const [name, section, path] of [
      ["Browse", "browse", /\/browse$/u],
      ["History", "history", /\/history$/u],
      ["Library", "library", /\/$/u],
    ] as const) {
      await bar.getByRole("link", { name }).click();
      await expect(page).toHaveURL(path);
      await expectTabChosen(page, section);
    }
    await openASeries(page);
    await expectTabChosen(page, "library");
    await bar.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/u);
    await expectTabChosen(page, "settings");
    await bar.getByRole("link", { name: "Library" }).click();
    await expect(page).toHaveURL(/\/$/u);
    await controls(page).getByRole("button", { name: "Cancel" }).click();

    await expect(page).toHaveURL(new RegExp(`${REPORT}$`, "u"));
    await expectTabChosen(page, "settings");
  });

  test("Back from the report after a capture leads to About, as before", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    await page.getByRole("link", { name: /^Report a problem/u }).click();
    await startCapturing(page);
    await openASeries(page);
    await captureButton(page).click();
    await page.getByRole("button", { name: "Use screenshot" }).click();
    await expect(
      page.getByRole("button", { name: "Preview screenshot" }),
    ).toBeFocused();

    await page.goBack();

    await expect(page).toHaveURL(/\/settings\/about$/u);
  });

  for (const [returning, finish] of [
    [
      "a picture is used",
      async (page: Page) => {
        await captureButton(page).click();
        await page.getByRole("button", { name: "Use screenshot" }).click();
      },
    ],
    [
      "capturing is cancelled",
      async (page: Page) => {
        await controls(page).getByRole("button", { name: "Cancel" }).click();
      },
    ],
  ] as const) {
    test(`the app's own Back and Settings land in one step after ${returning}`, async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("link", { name: "Settings" }).first().click();
      await page.getByRole("link", { name: /^About/u }).click();
      await page.getByRole("link", { name: /^Report a problem/u }).click();
      await startCapturing(page);
      await openASeries(page);
      await finish(page);
      await expect(page).toHaveURL(/\/settings\/about\/report$/u);
      const passedThrough: string[] = [];
      page.on("framenavigated", (frame) => {
        passedThrough.push(new URL(frame.url()).pathname);
      });

      await page.getByRole("link", { name: "Back to About" }).click();
      await expect(page).toHaveURL(/\/settings\/about$/u);
      await page.getByRole("link", { name: "Settings" }).first().click();
      await expect(page).toHaveURL(/\/settings$/u);

      expect(passedThrough).toEqual(["/settings/about", "/settings"]);
    });
  }
});

/** CI's Android emulator: on a screen this small a floating control covers whatever row sits under it. */
const SMALLEST_PHONE = { width: 320, height: 640 };
const PICTURE_AS_DRAWN = 411;

interface CheckFit {
  readonly scrolls: boolean;
  readonly actionsOnScreen: boolean;
  readonly picture: number;
}

/** Measures whether the check's actions stay on screen with nothing to scroll, and how tall its picture is drawn. */
async function fitOfCheck(check: Locator): Promise<CheckFit> {
  await settle(check);
  return check.evaluate((dialog) => {
    const picture = dialog.querySelector("img");
    const actions = [...dialog.querySelectorAll("button")].map((button) =>
      button.getBoundingClientRect(),
    );
    return {
      scrolls: dialog.scrollHeight > dialog.clientHeight,
      actionsOnScreen: actions.every(
        (box) => box.top >= 0 && box.bottom <= innerHeight,
      ),
      picture: picture?.getBoundingClientRect().height ?? 0,
    };
  });
}
const SERIES = 4;

/** A tap zone the size of half a page stays tappable beside the control; a row's button under it does not. */
const COVERED_SHARE = 0.25;

/** Every control a person or a test taps that the capture control still covers a quarter or more of once it is scrolled into view, as a tap scrolls it. */
async function coveredByTheControl(page: Page): Promise<string[]> {
  return page.evaluate((COVERED_SHARE) => {
    const control = document.querySelector(
      "section[aria-label='Screenshot for the report']",
    );
    if (control === null) {
      return ["no capture control"];
    }
    const isCovered = (element: Element): boolean => {
      const box = control.getBoundingClientRect();
      const target = element.getBoundingClientRect();
      const across =
        Math.min(target.right, box.right) - Math.max(target.left, box.left);
      const down =
        Math.min(target.bottom, box.bottom) - Math.max(target.top, box.top);
      return (
        across > 0 &&
        down > 0 &&
        across * down >= COVERED_SHARE * target.width * target.height
      );
    };
    return [
      ...document.querySelectorAll(
        "a, button, input, [role=switch], [role=button], [role=tab], [role=link]",
      ),
    ]
      .filter(
        (element) =>
          !control.contains(element) &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility !== "hidden",
      )
      .filter((element) => {
        if (!isCovered(element)) {
          return false;
        }
        element.scrollIntoView({ block: "nearest", behavior: "instant" });
        return isCovered(element);
      })
      .map(
        (element) =>
          element.getAttribute("aria-label") ??
          element.textContent.trim().slice(0, 40),
      );
  }, COVERED_SHARE);
}

test.describe(
  "Android report screenshots on CI's 320 by 640 phone",
  { tag: "@native" },
  () => {
    test.use({ backend: captureBackend(), viewport: SMALLEST_PHONE });

    test.beforeEach(({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      startAfresh(page);
    });

    function smallCaptureButton(page: Page): Locator {
      return page
        .getByRole("region", { name: "Screenshot for the report" })
        .getByRole("button", { name: "Capture" });
    }

    /** True when a tap at the middle of the target lands on it, nothing drawn over it. */
    async function isTappable(target: Locator): Promise<boolean> {
      return target.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return (
          box.top >= 0 &&
          box.bottom <= innerHeight &&
          hit !== null &&
          element.contains(hit)
        );
      });
    }

    test("the review dialog fits and both its buttons can be tapped", async ({
      page,
    }) => {
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      await expect(smallCaptureButton(page)).toBeFocused();

      await smallCaptureButton(page).click();

      const check = page.getByRole("dialog", { name: "Check screenshot" });
      await expect(check).toBeVisible();
      for (const name of ["Cancel", "Use screenshot"]) {
        await expect
          .poll(() => isTappable(check.getByRole("button", { name })), {
            message: name,
          })
          .toBe(true);
      }
    });

    test("the review dialog's picture gives way so its actions stay on screen with nothing to scroll", async ({
      page,
    }) => {
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      await expect(smallCaptureButton(page)).toBeFocused();
      await smallCaptureButton(page).click();
      const check = page.getByRole("dialog", { name: "Check screenshot" });
      await expect(check).toBeVisible();
      await expect
        .poll(async () => (await fitOfCheck(check)).actionsOnScreen)
        .toBe(true);

      const fit = await fitOfCheck(check);

      expect({
        scrolls: fit.scrolls,
        actionsOnScreen: fit.actionsOnScreen,
      }).toEqual({ scrolls: false, actionsOnScreen: true });
      expect(fit.picture).toBeGreaterThan(0);
      expect(fit.picture).toBeLessThan(PICTURE_AS_DRAWN);
    });

    test("a refusal's notice leaves Capture and Cancel free to tap", async ({
      page,
    }) => {
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      const edit = `/series/${sampleSeriesId(SERIES)}/edit`;
      await page.evaluate((href) => {
        const link = document.createElement("a");
        link.href = href;
        document.body.append(link);
        link.click();
        link.remove();
      }, edit);
      await expect(page).toHaveURL((url) => url.pathname === edit);

      await smallCaptureButton(page).click();

      await expect(
        page.getByText("This screen can’t be captured while you’re editing."),
      ).toBeVisible();
      const control = page.getByRole("region", {
        name: "Screenshot for the report",
      });
      for (const name of ["Capture", "Cancel"]) {
        expect(
          await isTappable(control.getByRole("button", { name })),
          name,
        ).toBe(true);
      }
    });

    for (const place of [
      "/",
      "/browse",
      "/history",
      "/search",
      "/settings",
      "/settings/library",
      "/settings/about",
      `/series/${sampleSeriesId(SERIES)}`,
    ]) {
      test(`the capture control covers nothing to tap on ${place}, the bottom bar included`, async ({
        page,
      }) => {
        await serveSampleArt(page);
        await page.goto(REPORT);
        await page.getByRole("button", { name: "Add a screenshot" }).click();
        await page.evaluate((href) => {
          const link = document.createElement("a");
          link.href = href;
          document.body.append(link);
          link.click();
          link.remove();
        }, place);
        await expect(page).toHaveURL((url) => url.pathname === place);
        await settleOnceAnswered(page);

        expect(await coveredByTheControl(page)).toEqual([]);
      });
    }

    test("the capture control covers none of the reader's controls", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      const book = `/read/${sampleBookId(SERIES, 1)}`;
      await page.evaluate((href) => {
        const link = document.createElement("a");
        link.href = href;
        document.body.append(link);
        link.click();
        link.remove();
      }, book);
      await expect(page).toHaveURL((url) => url.pathname === book);
      await settleOnceAnswered(page);
      const show = page.getByRole("button", { name: "Show the controls" });
      if (await show.isVisible()) {
        await show.click();
      }
      await expect(
        page.getByRole("button", { name: "Hide the controls" }),
      ).toBeVisible();

      expect(await coveredByTheControl(page)).toEqual([]);
    });

    test("two fingers leave a long strip and the capture control at their own size", async ({
      page,
      browserName,
      isMobile,
    }) => {
      test.skip(
        browserName !== "chromium" || !isMobile,
        "real touches go through Chromium's DevTools protocol",
      );
      await page.addInitScript((series) => {
        localStorage.setItem(
          `omnileaf.readingDirection.${series}`,
          "longStrip",
        );
        localStorage.setItem("omnileaf.readerGuide.strip", "seen");
      }, sampleSeriesId(SERIES));
      await serveSampleArt(page);
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      const book = `/read/${sampleBookId(SERIES, 1)}`;
      await page.evaluate((href) => {
        const link = document.createElement("a");
        link.href = href;
        document.body.append(link);
        link.click();
        link.remove();
      }, book);
      await expect(page).toHaveURL((url) => url.pathname === book);
      await expect(page.locator("[data-strip]")).toBeVisible();
      await settleOnceAnswered(page);

      for (const pinched of [
        page.locator("[data-strip]"),
        reportCaptureControls(page),
      ]) {
        const { x, y, width, height } = await boxOf(pinched);
        const fingers = await twoFingersOn(
          page,
          { x: x + width / 2, y: y + height / 2 },
          12,
        );
        await fingers.spreadTo(150);
        await fingers.release();
        expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
      }

      await takeReportPicture(page);
    });
  },
);

test.describe(
  "Android report screenshots on a tablet",
  { tag: "@native" },
  () => {
    test.use({
      backend: captureBackend(),
      viewport: { width: 820, height: 1180 },
    });

    test.beforeEach(({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      startAfresh(page);
    });

    test("draws the review dialog's corners, padding and text buttons as on a phone", async ({
      page,
    }) => {
      await page.goto(REPORT);
      await page.getByRole("button", { name: "Add a screenshot" }).click();
      const check = await takeReportPicture(page);
      await settle(check);

      const look = await check.evaluate((element) => {
        const use = [...element.querySelectorAll("button")].find(
          (button) => button.textContent.trim() === "Use screenshot",
        );
        return {
          corners: getComputedStyle(element).borderTopLeftRadius,
          padding: getComputedStyle(element).padding,
          useFilled:
            use !== undefined &&
            getComputedStyle(use).backgroundColor !== "rgba(0, 0, 0, 0)",
        };
      });

      expect(look).toEqual({
        corners: "28px",
        padding: "24px",
        useFilled: false,
      });
    });
  },
);

test.describe(
  "Android report screenshots with the largest text",
  { tag: "@native" },
  () => {
    test.skip(
      ({ isMobile }) => !isMobile,
      "the system text size reaches phones and tablets",
    );
    testOnlyInItsWebview("android");
    test.use({ backend: captureBackend() });

    test.beforeEach(async ({ page }) => {
      startAfresh(page);
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    function bar(page: Page): Locator {
      return page.locator("section[data-keeps-overlays-open]");
    }

    const WORDS = { en: english, "en-XA": pseudo } as const;

    async function choosing(
      page: Page,
      language: keyof typeof WORDS,
    ): Promise<void> {
      await page.addInitScript((chosen) => {
        window.localStorage.setItem("omnileaf.language", chosen);
      }, language);
      await page.goto(REPORT);
      await page
        .getByRole("button", {
          name: WORDS[language].report_screenshot_add,
          exact: true,
        })
        .click();
      await expect(bar(page)).toBeVisible();
    }

    for (const language of ["en", "en-XA"] as const) {
      test(`the capture bar fits in ${language}`, async ({ page }) => {
        await choosing(page, language);

        expect(
          await sidewaysOverflow(page, "section[data-keeps-overlays-open]"),
        ).toEqual([]);
        expect(await targetsTooSmall(page)).toEqual([]);
      });

      test(`the review dialog fits in ${language}`, async ({ page }) => {
        await choosing(page, language);
        await bar(page).getByRole("button").last().click();

        await expect(page.getByRole("dialog")).toBeVisible();
        expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      });

      test(`the Screenshot row with a picture taken fits in ${language}`, async ({
        page,
      }) => {
        await choosing(page, language);
        await bar(page).getByRole("button").last().click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("button").last().click();
        await expect(dialog).toHaveCount(0);

        expect(await sidewaysOverflow(page, "main")).toEqual([]);
      });

      test(`a refusal's notice fits in ${language}`, async ({ page }) => {
        await choosing(page, language);
        const edit = `/series/${sampleSeriesId(SERIES)}/edit`;
        await page.evaluate((href) => {
          const link = document.createElement("a");
          link.href = href;
          document.body.append(link);
          link.click();
          link.remove();
        }, edit);
        await expect(page).toHaveURL((url) => url.pathname === edit);
        await bar(page).getByRole("button").last().click();

        await expect(
          page.locator("[data-notice-region] li").first(),
        ).toBeVisible();
        expect(await sidewaysOverflow(page, "[data-notice-region]")).toEqual(
          [],
        );
        expect(
          await sidewaysOverflow(page, "section[data-keeps-overlays-open]"),
        ).toEqual([]);
      });
    }

    for (const size of [undefined, SMALLEST_PHONE]) {
      test(`the review dialog keeps its actions on screen, the picture giving way, ${size === undefined ? "on the phone" : "at 320 by 640"}`, async ({
        page,
      }) => {
        if (size !== undefined) {
          await page.setViewportSize(size);
        }
        await choosing(page, "en");
        await bar(page).getByRole("button").last().click();
        const check = page.getByRole("dialog", { name: "Check screenshot" });
        await expect(check).toBeVisible();
        await expect
          .poll(async () => (await fitOfCheck(check)).actionsOnScreen)
          .toBe(true);

        const fit = await fitOfCheck(check);

        expect({
          scrolls: fit.scrolls,
          actionsOnScreen: fit.actionsOnScreen,
        }).toEqual({
          scrolls: false,
          actionsOnScreen: true,
        });
        expect(fit.picture).toBeGreaterThan(0);
      });
    }
  },
);
