import type { Locator, Page } from "@playwright/test";

import type { Theme, ThemePreference } from "../../src/lib/ipc/bindings.ts";
import {
  DEFAULT_BACKEND,
  expect,
  pixelAt,
  pixelOf,
  screenshotPixels,
  test,
} from "./fixtures.ts";
import { CommandFailure, commandsAsked } from "./fake-backend.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  pauseTheClock,
  pressControl,
  READER_MORE,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import {
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const reports: {
  readonly theme: Theme;
  readonly preference: ThemePreference;
  readonly statusTheme: Theme;
}[] = [];
let delaySystemBars: (() => Promise<null>) | undefined;

function recordBars(
  theme: Theme,
  preference: ThemePreference,
  statusTheme: Theme | null,
): Promise<null> | null {
  reports.push({ theme, preference, statusTheme: statusTheme ?? theme });
  return delaySystemBars?.() ?? null;
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    matchSystemBars: recordBars,
    matchAndroidAppearance: ({ theme, preference, page }) =>
      page.kind === "reader"
        ? recordBars("dark", preference, page.statusTheme)
        : recordBars(theme, preference, null),
  },
});

test.beforeEach(() => {
  reports.length = 0;
  delaySystemBars = undefined;
});

function lastReportedTheme(): Theme | undefined {
  return reports.at(-1)?.theme;
}

function lastReportedStatusTheme(): Theme | undefined {
  return reports.at(-1)?.statusTheme;
}

function lastReportedPreference(): ThemePreference | undefined {
  return reports.at(-1)?.preference;
}

test("reports the device's theme when the app opens", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });

  await page.goto("/");

  await expect.poll(lastReportedTheme).toBe("dark");
});

test("reports the device's new theme when it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect.poll(lastReportedTheme).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });

  await expect.poll(lastReportedTheme).toBe("dark");
});

test("reports the theme chosen in Settings > Appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings/appearance");
  await expect.poll(lastReportedTheme).toBe("dark");

  await page.getByRole("radio", { name: "Light" }).click();

  await expect.poll(lastReportedTheme).toBe("light");
});

test("reports that the theme follows the device until one is chosen", async ({
  page,
}) => {
  await page.goto("/settings/appearance");
  await expect.poll(lastReportedPreference).toBe("system");

  await page.getByRole("radio", { name: "Dark" }).click();

  await expect.poll(lastReportedPreference).toBe("dark");
});

test("asks for light bar icons over the dark reader while a book is open, whatever the theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await servePages(page);
  await page.goto("/");
  await expect.poll(lastReportedTheme).toBe("light");

  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await expect.poll(lastReportedTheme).toBe("dark");
  await page.keyboard.press("Escape");

  await expect.poll(lastReportedTheme).toBe("light");
  expect(lastReportedPreference()).toBe("system");
});

test("draws the bars dark over a book that couldn't be opened, as the reader's own screen", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });

  await page.goto("/read/not-a-book");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "This book isn’t in your library",
    }),
  ).toBeVisible();

  await expect.poll(lastReportedTheme).toBe("dark");
});

const ANDROID_STATUS_INSET = 24;
const STATUS_STRIP_SAMPLE = {
  x: 12,
  y: 0,
  width: 1,
  height: ANDROID_STATUS_INSET,
};
const HEADER_FRAMES = [0.25, 0.75];
const FLOATING_BAR_GUTTER_X = 64;
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const TABLET_SIZES = [
  { width: 700, height: 768 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
] as const;

function androidStatusHandoff(page: Page): Locator {
  return page.locator("[data-android-status-bar-handoff]");
}

async function statusStrip(
  page: Page,
  sample = STATUS_STRIP_SAMPLE,
): Promise<number[][]> {
  const strip = await screenshotPixels(page, sample, "allow");
  return HEADER_FRAMES.map((share) =>
    pixelAt(strip, 0, Math.floor(strip.height * share)),
  );
}

async function pauseHeaderTransition(
  page: Page,
  control: string,
): Promise<void> {
  const moving = await page
    .getByRole("button", { name: control, exact: true })
    .evaluate(async (button) => {
      if (!(button instanceof HTMLButtonElement)) {
        throw new Error("the reader's control zone is missing");
      }
      button.click();
      await new Promise(requestAnimationFrame);
      const animations =
        document
          .querySelector("main > header")
          ?.getAnimations({ subtree: true }) ?? [];
      for (const animation of animations) {
        animation.pause();
      }
      return animations.some(
        (animation) =>
          animation.effect instanceof KeyframeEffect &&
          animation.effect.getKeyframes().some((frame) => "opacity" in frame),
      );
    });
  expect(moving).toBe(true);
}

async function statusDuringHeaderTransition(
  page: Page,
  sample = STATUS_STRIP_SAMPLE,
  frames = HEADER_FRAMES,
): Promise<number[][][]> {
  const header = page.locator("main > header");
  const samples = [];
  for (const share of frames) {
    await header.evaluate((element, position) => {
      for (const animation of element.getAnimations({ subtree: true })) {
        const duration = Number(animation.effect?.getTiming().duration ?? 0);
        animation.currentTime = duration * position;
      }
    }, share);
    samples.push(await statusStrip(page, sample));
  }
  await header.evaluate((element) => {
    for (const animation of element.getAnimations({ subtree: true })) {
      animation.finish();
    }
  });
  return samples;
}

test.describe("Android reader status bar", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Android's status bar has its own style");
    await page.addInitScript((inset) => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.setProperty(
          "--system-inset-top",
          `${String(inset)}px`,
        );
      });
    }, ANDROID_STATUS_INSET);
    await servePages(page);
  });

  for (const solid of [false, true]) {
    test(`updates the status icons with ${solid ? "solid" : "see-through"} controls in Reading settings`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: "light" });
      if (solid) {
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.solidReaderBars", "on");
        });
      }
      await page.goto(`/read/${BOOK_ID}`);
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await pressControl(
        page.getByRole("button", { name: "Reading settings", exact: true }),
      );
      await showReadingSettingsTab(page, "Controls");

      const controls = new ReaderChoice(
        page.getByRole("dialog", { name: "Reading settings" }),
        { field: "Controls" },
      );
      await controls.choose("Match the app");

      await expect(controls.showing("Match the app")).toBeVisible();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Show the controls" }).tap();
      await expect.poll(lastReportedStatusTheme).toBe("light");
      expect(lastReportedTheme()).toBe("dark");

      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await showReadingSettingsTab(page, "Controls");
      await controls.choose("Dark");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Show the controls" }).tap();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
    });
  }

  test("uses the tap guide's status backdrop until the guide is dismissed", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto("/settings/reading");
    await page.getByRole("button", { name: "Replay the tap guide" }).click();
    await page.goto(`/read/${BOOK_ID}`);

    const guide = page.getByRole("note", { name: /to turn pages$/u });
    await expect(guide).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");
    const protection = page.locator("[data-reader-status-protection]");
    await expect(androidStatusHandoff(page)).toHaveCount(0);
    const guideFill = await protection.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    const guidePixel = await pixelOf(page, guideFill);
    expect(await statusStrip(page)).toEqual([guidePixel, guidePixel]);

    await guide.getByRole("button", { name: "Got it" }).click();

    await expect(guide).toBeHidden();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await expect(protection).toHaveCSS("opacity", "0.75");
    await expect(androidStatusHandoff(page)).toHaveCount(0);
    const pageFill = await page
      .locator("main")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    const pagePixel = await pixelOf(page, pageFill);
    expect(await statusStrip(page)).toEqual([pagePixel, pagePixel]);
  });

  test("keeps one status backdrop across a tablet while keyboard shortcuts are open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(sheet).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    const protection = page.locator("[data-reader-status-protection]");
    await expect(protection).toHaveCSS("width", "1024px");
    await expect(protection).toHaveCSS("height", "24px");
    await expect(protection).toHaveCSS("opacity", "1");
    await expect(protection).toHaveCSS(
      "background-color",
      await sheet.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    );
    await expect(sheet).toHaveCSS("inset-block-start", "24px");

    await sheet
      .getByRole("button", { name: "Close keyboard shortcuts" })
      .click();

    await expect(sheet).toBeHidden();
    const header = page.locator("main > header");
    await expect(header).toHaveCSS("opacity", "1");
    await expect(protection).toHaveCount(0);
    expect((await header.boundingBox())?.y).toBe(0);
    expect(lastReportedStatusTheme()).toBe("dark");
  });

  for (const { device, viewport } of [
    { device: "phone", viewport: undefined },
    ...TABLET_SIZES.map((viewport) => ({
      device: `${String(viewport.width)}x${String(viewport.height)} tablet`,
      viewport,
    })),
  ]) {
    for (const solid of [false, true]) {
      test(`keeps the status inset readable while ${solid ? "solid" : "see-through"} controls animate on a ${device}`, async ({
        page,
      }) => {
        if (viewport !== undefined) {
          await page.setViewportSize(viewport);
        }
        await page.emulateMedia({
          colorScheme: "dark",
          reducedMotion: "no-preference",
        });
        await page.addInitScript((hasSolidBars) => {
          localStorage.setItem(
            "omnileaf.readerSettings.all",
            JSON.stringify({ background: "white" }),
          );
          if (hasSolidBars) {
            localStorage.setItem("omnileaf.solidReaderBars", "on");
          }
        }, solid);
        await page.goto(`/read/${BOOK_ID}`);
        const header = page.locator("main > header");
        await expect(header).toHaveCSS("opacity", "1");
        await page
          .getByRole("button", { name: "Hide the controls", exact: true })
          .click();
        await expect(header).toHaveCSS("opacity", "0");
        await expect(androidStatusHandoff(page)).toHaveCount(0);
        const pageBackdrop = await statusStrip(page);

        await pauseHeaderTransition(page, "Show the controls");
        await expect.poll(lastReportedStatusTheme).toBe("dark");
        await expect(androidStatusHandoff(page)).toHaveCount(0);
        const showing = await statusDuringHeaderTransition(page);
        const controlsBackdrop = await statusStrip(page);

        await pauseHeaderTransition(page, "Hide the controls");
        await expect.poll(lastReportedStatusTheme).toBe("light");
        await expect(androidStatusHandoff(page)).toHaveCount(0);
        const hiding = await statusDuringHeaderTransition(page);
        expect({ showing, hiding }).toEqual({
          showing: [controlsBackdrop, controlsBackdrop],
          hiding: [pageBackdrop, pageBackdrop],
        });
      });
    }
  }

  test("keeps the bottom of the status inset clear while the floating bar of a phone on its side moves", async ({
    page,
  }) => {
    const frames = [0.25, 0.5, 0.75];
    const bottomRow = {
      x: FLOATING_BAR_GUTTER_X,
      y: ANDROID_STATUS_INSET - 1,
      width: 1,
      height: 1,
    };
    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await page.emulateMedia({
      colorScheme: "dark",
      reducedMotion: "no-preference",
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    const header = page.locator("main > header");
    await expect(header).toHaveCSS("opacity", "1");
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await expect(androidStatusHandoff(page)).toHaveCount(0);
    const white = await pixelOf(page, "white");
    const headerBox = await header.boundingBox();
    if (headerBox === null) {
      throw new Error("the reader header is missing");
    }
    const shadowRow = {
      ...bottomRow,
      y: Math.ceil(headerBox.y + headerBox.height),
    };
    expect(await statusStrip(page, shadowRow)).not.toEqual([white, white]);

    await pauseHeaderTransition(page, "Hide the controls");
    const hiding = await statusDuringHeaderTransition(page, bottomRow, frames);
    await pauseHeaderTransition(page, "Show the controls");
    const showing = await statusDuringHeaderTransition(page, bottomRow, frames);

    const clearFrames = frames.map(() => [white, white]);
    expect({ hiding, showing }).toEqual({
      hiding: clearFrames,
      showing: clearFrames,
    });
    await expect.poll(lastReportedStatusTheme).toBe("light");
  });

  test("protects the status row while Android takes a new icon style", async ({
    page,
  }) => {
    await page.emulateMedia({
      colorScheme: "light",
      reducedMotion: "reduce",
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ controls: "matchApp" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await page
      .getByRole("button", { name: "Hide the controls", exact: true })
      .click();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    const handoff = androidStatusHandoff(page);
    await expect(handoff).toHaveCount(0);
    const pageBackdrop = await statusStrip(page);
    const neutral = await pixelOf(page, "#757575");
    const replies: (() => void)[] = [];
    delaySystemBars = () =>
      new Promise<null>((resolve) => {
        replies.push(() => {
          resolve(null);
        });
      });

    try {
      await page
        .getByRole("button", { name: "Show the controls", exact: true })
        .click();
      await expect.poll(lastReportedStatusTheme).toBe("light");
      expect(await statusStrip(page)).toEqual([neutral, neutral]);

      replies.shift()?.();
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      await expect(handoff).toBeVisible();
      await expect(handoff).toHaveCount(0);
      const controlsBackdrop = await statusStrip(page);
      expect(controlsBackdrop).not.toEqual(pageBackdrop);

      await page
        .getByRole("button", { name: "Hide the controls", exact: true })
        .click();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      expect(await statusStrip(page)).toEqual([neutral, neutral]);

      await page
        .getByRole("button", { name: "Show the controls", exact: true })
        .click();
      expect(await statusStrip(page)).toEqual([neutral, neutral]);
      expect(lastReportedStatusTheme()).toBe("dark");

      replies.shift()?.();
      await expect.poll(lastReportedStatusTheme).toBe("light");
      expect(await statusStrip(page)).toEqual([neutral, neutral]);
      replies.shift()?.();
      await expect(handoff).toHaveCount(0);
      expect(await statusStrip(page)).toEqual(controlsBackdrop);

      delaySystemBars = undefined;
      await page
        .getByRole("button", { name: "Hide the controls", exact: true })
        .click();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await expect(handoff).toHaveCount(0);
      expect(await statusStrip(page)).toEqual(pageBackdrop);
    } finally {
      for (const reply of replies) {
        reply();
      }
    }
  });

  for (const failure of ["a native error", "a transport rejection"]) {
    test(`clears the handoff after exiting the reader with ${failure}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(`/read/${BOOK_ID}`);
      await waitForTheBook(page);
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      const handoff = androidStatusHandoff(page);
      await expect(handoff).toHaveCount(0);
      const exitReply = Promise.withResolvers<null>();
      delaySystemBars = () => exitReply.promise;

      try {
        await page.keyboard.press("Escape");
        await expect(page).not.toHaveURL(/\/read\//u);
        await expect.poll(lastReportedStatusTheme).toBe("light");
        await expect(handoff).toBeVisible();

        exitReply.reject(
          failure === "a native error"
            ? new CommandFailure({
                code: "internal",
                message: "bar update failed",
              })
            : new Error("system bars transport disconnected"),
        );

        await expect(handoff).toHaveCount(0);
      } finally {
        delaySystemBars = undefined;
        exitReply.resolve(null);
      }
    });
  }

  test("keeps the latest handoff painted when a superseded request fails", async ({
    page,
  }) => {
    await page.clock.install();
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ controls: "matchApp" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect.poll(lastReportedStatusTheme).toBe("light");
    const handoff = androidStatusHandoff(page);
    await expect(handoff).toHaveCount(0);
    const firstReply = Promise.withResolvers<null>();
    const latestReply = Promise.withResolvers<null>();
    const replies = [firstReply, latestReply];
    delaySystemBars = () => replies.shift()?.promise ?? Promise.resolve(null);
    await pauseTheClock(page);

    try {
      await page
        .getByRole("button", { name: "Hide the controls", exact: true })
        .click();
      await page.clock.resume();
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await page
        .getByRole("button", { name: "Show the controls", exact: true })
        .click();

      firstReply.reject(new Error("superseded transport disconnected"));
      await expect.poll(lastReportedStatusTheme).toBe("light");
      await page.clock.runFor(500);

      await expect(handoff).toBeVisible();
      latestReply.resolve(null);
      await expect(handoff).toHaveCount(0);
    } finally {
      delaySystemBars = undefined;
      firstReply.resolve(null);
      latestReply.resolve(null);
    }
  });

  test("protects a later reader request for the same style after a native error", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect.poll(lastReportedStatusTheme).toBe("dark");
    const handoff = androidStatusHandoff(page);
    delaySystemBars = () =>
      Promise.reject(
        new CommandFailure({ code: "internal", message: "bar update failed" }),
      );

    await page
      .getByRole("button", { name: "Hide the controls", exact: true })
      .click();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await expect(handoff).toHaveCount(0);

    const count = reports.length;
    const nextReply = Promise.withResolvers<null>();
    delaySystemBars = () => nextReply.promise;
    try {
      await page.emulateMedia({ colorScheme: "light" });
      await expect.poll(() => reports.length).toBeGreaterThan(count);
      expect(lastReportedStatusTheme()).toBe("light");
      await expect(handoff).toBeVisible();
      nextReply.resolve(null);
      await expect(handoff).toHaveCount(0);
    } finally {
      delaySystemBars = undefined;
      nextReply.resolve(null);
    }
  });

  test("follows the page backdrop when controls hide and restores the shell on exit", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({
          background: "white",
        }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    const protection = page.locator("[data-reader-status-protection]");
    await expect(protection).toHaveCount(0);
    await page
      .locator("[data-tap-zones]")
      .getByRole("button", { name: "Next page", exact: true })
      .click();

    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await expect(protection).toHaveCSS("height", "24px");
    await expect(protection).toHaveCSS("opacity", "0.75");

    const ground = await page.locator("main").evaluate((element) => {
      return getComputedStyle(element).backgroundColor;
    });
    await expect(protection).toHaveCSS("background-color", ground);
    const reportCount = reports.length;
    await page
      .locator("[data-tap-zones]")
      .getByRole("button", { name: "Next page", exact: true })
      .click();
    await expect(
      page.getByRole("img", { name: "Page 3", exact: true }),
    ).toBeVisible();
    expect(reports).toHaveLength(reportCount);

    await page
      .getByRole("button", { name: "Show the controls", exact: true })
      .click();

    await expect.poll(lastReportedStatusTheme).toBe("dark");
    await expect(protection).toHaveCount(0);

    await page
      .getByRole("button", { name: "Hide the controls", exact: true })
      .click();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await page.keyboard.press("Escape");

    await expect(page).not.toHaveURL(/\/read\//u);
    await expect.poll(lastReportedStatusTheme).toBe("dark");
    expect(lastReportedPreference()).toBe("system");
  });
});
