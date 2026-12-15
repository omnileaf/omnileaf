import type { Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  FAKE_APP_VERSION,
  FAKE_REPORT_CODE,
  MEDIUM_MIN_WIDTH,
  tabTo,
  test,
  tokenColour,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const ROWS = [
  { name: "Version and device", icon: "info" },
  { name: "Log", icon: "scroll-text" },
  { name: "Open on GitHub", icon: "globe" },
  { name: "Copy report", icon: "copy" },
  { name: "Save as a file", icon: "save" },
] as const;

const REPLY_EMAIL = "Email for a reply (optional)";

const WAYS = ["Open on GitHub", "Copy report", "Save as a file"] as const;

const TABLET = { width: MEDIUM_MIN_WIDTH + 100, height: 1000 };
const PHONE = { width: 390, height: 844 };
const SCREENS = { phone: PHONE, tablet: TABLET } as const;
const TABLET_GAP_UNDER_SEND = 17;
const PHONE_GAP_UNDER_SEND = 17;

const HINTED_ROWS = ["Version and device", "Log"] as const;

async function rowSubtitleType(
  page: Page,
): Promise<{ fontSize: string; lineHeight: string }> {
  await page.waitForFunction(
    () => document.documentElement.dataset.platform !== undefined,
  );
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.fontSize = "var(--native-text-row-subtitle)";
    probe.style.lineHeight = "var(--native-leading-row-subtitle)";
    document.body.append(probe);
    const { fontSize, lineHeight } = getComputedStyle(probe);
    probe.remove();
    return { fontSize, lineHeight };
  });
}

async function gapUnderSend(page: Page): Promise<number> {
  const send = page.getByRole("button", { name: "Send to Omnileaf" });
  const note = page.locator(
    `#${String(await send.getAttribute("aria-describedby"))}`,
  );
  const heading = page.getByRole("heading", { name: "Other ways to send it" });
  const noteBox = await boxOf(note);
  const noteEndPadding = await note.evaluate((element) =>
    parseFloat(getComputedStyle(element).paddingBlockEnd),
  );
  return (
    (await boxOf(heading)).y - (noteBox.y + noteBox.height - noteEndPadding)
  );
}

interface ReplyGaps {
  readonly aboveField: number;
  readonly fieldToHint: number;
  readonly hintToSend: number;
  readonly sendToNote: number;
}

async function replyGaps(page: Page, isOutlined: boolean): Promise<ReplyGaps> {
  const rows = await boxOf(
    page.getByRole("region", { name: "What’s included" }),
  );
  const textbox = page.getByRole("textbox", { name: REPLY_EMAIL });
  const field = await boxOf(isOutlined ? textbox.locator("xpath=..") : textbox);
  const hint = await boxOf(page.getByText(/^Used only to answer you/));
  const send = await boxOf(
    page.getByRole("button", { name: "Send to Omnileaf" }),
  );
  const note = await boxOf(page.getByText(/^No account needed/));
  return {
    aboveField: field.y - (rows.y + rows.height),
    fieldToHint: hint.y - (field.y + field.height),
    hintToSend: send.y - (hint.y + hint.height),
    sendToNote: note.y - (send.y + send.height),
  };
}

function roundedGaps(gaps: ReplyGaps): ReplyGaps {
  return {
    aboveField: Math.round(gaps.aboveField),
    fieldToHint: Math.round(gaps.fieldToHint),
    hintToSend: Math.round(gaps.hintToSend),
    sendToNote: Math.round(gaps.sendToNote),
  };
}

test.describe(
  "Report a problem on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's fields and buttons");
    });

    test("draws the reply email as a 56px outlined field with a 4px corner, flat on the page", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const field = page.getByRole("textbox", {
        name: "Email for a reply (optional)",
      });

      const outline = field.locator("xpath=..");

      expect((await boxOf(outline)).height).toBeCloseTo(56, 0);
      await expect(outline).toHaveCSS("border-top-left-radius", "4px");
      await expect(field).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(outline).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    });

    test("leaves the reply email's field empty, with no example address in it", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const field = page.getByRole("textbox", { name: REPLY_EMAIL });

      await expect(field).toBeVisible();
      await expect(field).not.toHaveAttribute("placeholder");
    });

    test("rests the empty reply email's label inside its field, 16px in, in 16px muted type, and lifts it onto the outline on focus", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const field = page.getByRole("textbox", { name: REPLY_EMAIL });
      const outline = await boxOf(field.locator("xpath=.."));
      const label = page.getByText(REPLY_EMAIL, { exact: true });
      const wordsOf = () =>
        label.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { x, y, height } = range.getBoundingClientRect();
          return { x, middle: y + height / 2 };
        });

      const resting = await wordsOf();
      expect(Math.abs(resting.x - outline.x - 16)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(resting.middle - (outline.y + outline.height / 2)),
      ).toBeLessThanOrEqual(1);
      await expect(label).toHaveCSS("font-size", "16px");
      await expect(label).toHaveCSS(
        "color",
        await tokenColour(page, "--color-muted"),
      );

      await field.focus();
      await expect(label).toHaveCSS("font-size", "12px");
      const lifted = await wordsOf();
      expect(Math.abs(lifted.x - outline.x - 16)).toBeLessThanOrEqual(1);
      expect(Math.abs(lifted.middle - outline.y)).toBeLessThanOrEqual(1);
    });

    test("leaves 16px and a line under Send to Omnileaf's note", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");

      await expect
        .poll(() => gapUnderSend(page))
        .toBeCloseTo(PHONE_GAP_UNDER_SEND, 0);
    });

    test("spaces the reply email as the board does: 8px above the field, its hint 4px under it, Send 16px under the hint and its note 8px under Send", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");

      expect(roundedGaps(await replyGaps(page, true))).toEqual({
        aboveField: 8,
        fieldToHint: 4,
        hintToSend: 16,
        sendToNote: 8,
      });
    });

    test("starts what the report holds right under the intro", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const intro = await boxOf(
        page.getByText(/^Nothing is sent until you choose/),
      );
      const rows = await boxOf(
        page.getByRole("region", { name: "What’s included" }),
      );

      expect(rows.y - (intro.y + intro.height)).toBeCloseTo(0, 0);
    });

    test.describe("with a log to show", () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          problemReport: () => ({
            code: FAKE_REPORT_CODE,
            version: FAKE_APP_VERSION,
            system: null,
            log: ["opened the library"],
          }),
        },
      });

      test("sets the log's Show as a 40px plain button in 14px type, 24px in from the end", async ({
        page,
      }) => {
        await page.goto("/settings/about/report");
        const show = page.getByRole("button", { name: "Show" });
        const box = await boxOf(show);

        expect(box.height).toBeCloseTo(40, 0);
        expect(PHONE.width - (box.x + box.width)).toBeCloseTo(24, 0);
        await expect(show).toHaveCSS("font-size", "14px");
        await expect(show).toHaveCSS(
          "color",
          await tokenColour(page, "--native-color-on-button-plain"),
        );
      });
    });

    test("sets the reply email's hint in 12/16 type, 16px into the field", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const field = await boxOf(
        page.getByRole("textbox", { name: REPLY_EMAIL }).locator("xpath=.."),
      );
      const hint = page.getByText(/^Used only to answer you/);
      const start = await hint.evaluate((element) =>
        parseFloat(getComputedStyle(element).paddingInlineStart),
      );

      await expect(hint).toHaveCSS("font-size", "12px");
      await expect(hint).toHaveCSS("line-height", "16px");
      expect((await boxOf(hint)).x + start - field.x).toBeCloseTo(16, 0);
    });

    test("sets Send to Omnileaf 56px tall in 16px type with a 24px icon", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const send = page.getByRole("button", { name: "Send to Omnileaf" });

      expect((await boxOf(send)).height).toBeCloseTo(56, 0);
      await expect(send).toHaveCSS("font-size", "16px");
      expect(await boxOf(send.locator("[data-icon=send]"))).toMatchObject({
        width: 24,
        height: 24,
      });
    });

    test("fills Send to Omnileaf in the accent, full width", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const send = page.getByRole("button", { name: "Send to Omnileaf" });

      await expect(send).toHaveCSS(
        "background-color",
        await tokenColour(page, "--native-color-button-primary"),
      );
    });

    for (const { name, icon } of ROWS) {
      test(`sets ${name} flush as a Settings row, its bare 24px icon at x=16 and its name at x=56`, async ({
        page,
      }) => {
        await page.goto("/settings/about/report");
        const row = page
          .getByRole("listitem")
          .filter({ has: page.getByText(name, { exact: true }) });
        const label = row.getByText(name, { exact: true });

        const glyph = await boxOf(row.locator(`[data-icon=${icon}]`));

        expect(glyph.x).toBe(16);
        expect(glyph.width).toBe(24);
        expect((await boxOf(label)).x).toBe(56);
        expect((await boxOf(row)).x).toBe(0);
        await expect(label).toHaveCSS("font-size", "16px");
        await expect(label).toHaveCSS("font-weight", "400");
      });
    }

    for (const name of WAYS) {
      test(`rings ${name} in the accent like a Settings row when the keyboard reaches it`, async ({
        page,
      }) => {
        await page.goto("/settings/about/report");
        const row = page.getByRole("button", { name: new RegExp(`^${name}`) });

        await page.getByRole("textbox", { name: REPLY_EMAIL }).focus();
        await tabTo(page, row);

        await expect(row).toHaveCSS("outline-style", "solid");
        await expect(row).toHaveCSS(
          "outline-color",
          await tokenColour(page, "--color-accent"),
        );
      });
    }

    test("draws no line between the rows inside either group", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const rows = page.getByRole("main").getByRole("listitem");
      await expect(rows).toHaveCount(ROWS.length + 1);

      const edges = await rows.evaluateAll((items) =>
        items.flatMap((item) => [
          getComputedStyle(item).borderTopWidth,
          getComputedStyle(item).borderBottomWidth,
        ]),
      );

      expect(new Set(edges)).toEqual(new Set(["0px"]));
    });

    test("heads Other ways to send it like a Settings group, in the accent right above its rows", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const group = page.getByRole("region", { name: "Other ways to send it" });
      const heading = group.getByRole("heading", {
        name: "Other ways to send it",
      });
      const firstRow = group.getByRole("listitem").first();

      const headingBox = await boxOf(heading);

      expect((await boxOf(firstRow)).y).toBeCloseTo(
        headingBox.y + headingBox.height,
        0,
      );
      await expect(heading).toHaveCSS("padding-top", "16px");
      await expect(heading).toHaveCSS("padding-bottom", "8px");
      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS(
        "color",
        await tokenColour(page, "--color-accent"),
      );
    });
  },
);

test.describe(
  "Report a problem on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("draws the reply email as the phone's outlined field, flat on the page", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const field = page.getByRole("textbox", { name: REPLY_EMAIL });

      await expect(field).toHaveCSS("border-top-left-radius", "4px");
      await expect(field).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(field.locator("xpath=..")).toHaveCSS(
        "background-color",
        "rgba(0, 0, 0, 0)",
      );
    });

    for (const { name, icon } of ROWS) {
      test(`sets ${name} flush as on a phone, its bare 24px icon 16px into the row and its name 56px in`, async ({
        page,
      }) => {
        await page.goto("/settings/about/report");
        const row = page
          .getByRole("listitem")
          .filter({ has: page.getByText(name, { exact: true }) });

        const rowStart = (await boxOf(row)).x;
        const glyph = await boxOf(row.locator(`[data-icon=${icon}]`));
        const label = await boxOf(row.getByText(name, { exact: true }));

        expect(glyph.x - rowStart).toBe(16);
        expect(glyph.width).toBe(24);
        expect(label.x - rowStart).toBe(56);
        await expect(row).toHaveCSS("border-bottom-width", "0px");
      });
    }

    for (const [screen, viewport] of Object.entries(SCREENS)) {
      for (const name of HINTED_ROWS) {
        test(`sets ${name}'s second line in the row subtitle type on a ${screen}`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await page.goto("/settings/about/report");
          const hint = page
            .getByRole("listitem")
            .filter({ has: page.getByText(name, { exact: true }) })
            .locator("[data-slot=item-description]");

          const { fontSize, lineHeight } = await rowSubtitleType(page);

          await expect(hint).toHaveCSS("font-size", fontSize);
          await expect(hint).toHaveCSS("line-height", lineHeight);
        });
      }
    }

    test("keeps its own gaps around the reply email", async ({ page }) => {
      await page.goto("/settings/about/report");

      expect(roundedGaps(await replyGaps(page, false))).toEqual({
        aboveField: 52,
        fieldToHint: 8,
        hintToSend: 24,
        sendToNote: 20,
      });
    });

    test("keeps its own 17px gap under Send to Omnileaf", async ({ page }) => {
      await page.goto("/settings/about/report");

      await expect
        .poll(() => gapUnderSend(page))
        .toBeCloseTo(TABLET_GAP_UNDER_SEND, 0);
    });
  },
);

const PREVIEW_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";

test.describe("Android report screenshots", { tag: "@native" }, () => {
  let captured: string[];
  let discarded: string[];
  let refuseMask: boolean;
  let failRetake: boolean;
  let failCapture: boolean;
  let saved: (string | null)[];
  let engineMode: boolean;
  let finishCapture: () => void;

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      setScreenshotMode: (on) => {
        if (on && refuseMask) {
          throw new CommandFailure({
            code: "internal",
            message: "mask failed",
          });
        }
        engineMode = on;
      },
      problemReport: () => ({
        code: FAKE_REPORT_CODE,
        version: FAKE_APP_VERSION,
        system: null,
        log: ["synthetic private log"],
      }),
      captureProblemReportScreenshot: async (id) => {
        captured.push(id);
        expect(engineMode).toBe(true);
        if (failCapture || (failRetake && captured.length === 2)) {
          throw new CommandFailure({
            code: "internal",
            message: "capture failed",
          });
        }
        await new Promise<void>((resolve) => {
          finishCapture = resolve;
        });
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
      saveProblemReportWithScreenshot: (_today, screenshotId) => {
        saved.push(screenshotId);
        return {
          place: { kind: "folder", folder: "Downloads" },
          file: "report.zip",
        };
      },
    },
  });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android report attachments");
    captured = [];
    discarded = [];
    refuseMask = false;
    failRetake = false;
    failCapture = false;
    saved = [];
    engineMode = false;
  });

  test("checks the masked capture, saves it on request and leaves failed retakes out", async ({
    page,
  }) => {
    failRetake = true;
    await page.goto("/settings/about/report");
    const email = page.getByRole("textbox", { name: REPLY_EMAIL });
    await email.fill("private@example.org");
    await page.getByRole("button", { name: "Show", exact: true }).click();

    await page.getByRole("button", { name: "Add a screenshot" }).click();

    const frame = page.locator("dialog[data-report-capture]:modal");
    await expect(frame).toBeVisible();
    const copy = page.locator("main button").filter({ hasText: "Copy report" });
    await expect(copy).toBeVisible();
    expect(await frame.locator("h1").count()).toBe(0);
    expect(
      await frame.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          viewport: [innerWidth, innerHeight],
          frame: [bounds.x, bounds.y, bounds.width, bounds.height],
          bands: Array.from(element.children, (child) => {
            const band = child.getBoundingClientRect();
            return [band.y, band.width, band.height];
          }),
        };
      }),
    ).toEqual({
      viewport: [390, 844],
      frame: [0, 0, 390, 844],
      bands: [
        [0, 390, 8],
        [836, 390, 8],
      ],
    });
    await expect(email).toBeHidden();
    await expect(page.getByText("synthetic private log")).toBeHidden();
    await expect.poll(() => captured.length).toBe(1);
    finishCapture();

    const check = page.getByRole("dialog", { name: "Check screenshot" });
    await expect(
      check.getByRole("img", { name: "Taken in Screenshot mode" }),
    ).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await check.getByRole("button", { name: "Use screenshot" }).click();
    await expect(email).toHaveValue("private@example.org");
    await expect.poll(() => engineMode).toBe(false);

    const save = page.getByRole("button", { name: "Save as a file" });
    await save.click();
    await expect(page.getByText("In Downloads: report.zip")).toBeVisible();
    const notice = page.getByRole("region", { name: /Notifications/ });
    await notice.getByRole("button", { name: "Dismiss" }).click();

    const include = page.getByRole("switch", {
      name: "Include the screenshot",
    });
    await include.click();
    await save.click();
    await expect(page.getByText("In Downloads: report.txt")).toBeVisible();
    await notice.getByRole("button", { name: "Dismiss" }).click();

    await page.getByRole("switch", { name: "Include the screenshot" }).click();
    await page.getByRole("button", { name: "Take another" }).click();
    await expect(
      page.getByText("Couldn’t take a screenshot. Try again."),
    ).toBeVisible();
    await save.click();

    await expect.poll(() => saved).toEqual([captured[0], null, null]);
  });

  test("captures a tap near the edge of the 48dp include target", async ({
    page,
  }) => {
    await page.goto("/settings/about/report");
    await page.getByRole("button", { name: "Add a screenshot" }).click();
    await expect.poll(() => captured.length).toBe(1);
    finishCapture();
    await page.getByRole("button", { name: "Use screenshot" }).click();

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
    await expect(include).toHaveAttribute("aria-checked", "false");
  });

  test("Back closes a delayed capture without leaving its report", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    await page.getByRole("link", { name: /^Report a problem/ }).click();
    const add = page.getByRole("button", { name: "Add a screenshot" });
    await add.click();
    await expect.poll(() => captured.length).toBe(1);

    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/about\/report$/);
    await expect(add).toBeVisible();
    await expect(page.locator("body")).not.toHaveAttribute(
      "data-report-capture-active",
      /./,
    );
    await expect.poll(() => engineMode).toBe(false);
    finishCapture();
    await expect.poll(() => discarded).toEqual([captured[0], captured[0]]);
    await expect(
      page.getByRole("dialog", { name: "Check screenshot" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect(page.getByText("In Downloads: report.txt")).toBeVisible();
    expect(saved).toEqual([null]);
  });

  test("rejects an undecodable preview and ignores a previous decode", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(
        HTMLImageElement.prototype,
        "decode",
      );
      const decode = original?.value as HTMLImageElement["decode"];
      let requested = 0;
      HTMLImageElement.prototype.decode = function () {
        if (!this.src.startsWith("data:image/png;base64,")) {
          return decode.call(this);
        }
        const current = ++requested;
        return new Promise<void>((resolve, reject) => {
          addEventListener(
            `test-decoded-${String(current)}`,
            () => {
              resolve();
            },
            {
              once: true,
            },
          );
          addEventListener(
            `test-broken-${String(current)}`,
            () => {
              reject(new Error("cannot decode"));
            },
            { once: true },
          );
          document.body.dataset.requestedPreview = String(current);
        });
      };
    });
    await page.goto("/settings/about/report");
    const add = page.getByRole("button", { name: "Add a screenshot" });
    const use = page.getByRole("button", { name: "Use screenshot" });
    const body = page.locator("body");

    await add.click();
    await expect.poll(() => captured.length).toBe(1);
    finishCapture();
    await expect(body).toHaveAttribute("data-requested-preview", "1");
    await expect(use).toBeDisabled();
    await page.getByRole("button", { name: "Cancel" }).click();

    await add.click();
    await expect.poll(() => captured.length).toBe(2);
    finishCapture();
    await expect(body).toHaveAttribute("data-requested-preview", "2");
    await page.evaluate(() => {
      dispatchEvent(new Event("test-decoded-1"));
    });
    await expect(use).toBeDisabled();

    await page.evaluate(() => {
      dispatchEvent(new Event("test-broken-2"));
    });
    await expect(add).toBeVisible();
    await expect(
      page.getByText("Couldn’t take a screenshot. Try again."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Save as a file" }).click();
    await expect.poll(() => saved).toEqual([null]);
  });

  test("fails closed when the engine cannot enable Screenshot mode", async ({
    page,
  }) => {
    refuseMask = true;
    await page.goto("/settings/about/report");
    await page.getByRole("button", { name: "Add a screenshot" }).click();
    await expect(
      page.getByText("Couldn’t take a screenshot. Try again."),
    ).toBeVisible();
    expect(captured).toEqual([]);
    await expect(page.locator("body")).not.toHaveAttribute(
      "data-report-capture-active",
      /./,
    );
  });

  async function takeWithKeyboard(page: Page, name: string): Promise<void> {
    const start = page.getByRole("button", { name, exact: true });
    await start.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => captured.length).toBeGreaterThan(0);
    finishCapture();
  }

  test("draws the taken screenshot as a 24px wide 2:3 thumbnail in the icon column, its title 56px in", async ({
    page,
  }) => {
    await page.goto("/settings/about/report");
    await takeWithKeyboard(page, "Add a screenshot");
    await page.getByRole("button", { name: "Use screenshot" }).click();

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

  test("puts focus on Take another once the screenshot is used", async ({
    page,
  }) => {
    await page.goto("/settings/about/report");
    await takeWithKeyboard(page, "Add a screenshot");
    const use = page.getByRole("button", { name: "Use screenshot" });
    await expect(use).toBeEnabled();
    await use.focus();
    await page.keyboard.press("Enter");

    await expect(
      page.getByRole("button", { name: "Take another" }),
    ).toBeFocused();
  });

  test("puts focus back on Add a screenshot when the check is cancelled", async ({
    page,
  }) => {
    await page.goto("/settings/about/report");
    await takeWithKeyboard(page, "Add a screenshot");
    await expect(
      page.getByRole("dialog", { name: "Check screenshot" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(
      page.getByRole("button", { name: "Add a screenshot" }),
    ).toBeFocused();
  });

  test("puts focus back on the thumbnail when its preview closes", async ({
    page,
  }) => {
    await page.goto("/settings/about/report");
    await takeWithKeyboard(page, "Add a screenshot");
    await page.getByRole("button", { name: "Use screenshot" }).click();
    const thumbnail = page.getByRole("button", { name: "Preview screenshot" });
    await thumbnail.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Done" }).click();

    await expect(thumbnail).toBeFocused();
  });

  test("puts focus on Add a screenshot when a capture fails", async ({
    page,
  }) => {
    failCapture = true;
    await page.goto("/settings/about/report");
    const add = page.getByRole("button", { name: "Add a screenshot" });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("Couldn’t take a screenshot. Try again."),
    ).toBeVisible();

    await expect(add).toBeFocused();
  });
});
