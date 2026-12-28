import english from "../../messages/en.json" with { type: "json" };
import type { Locator, Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { TROUBLED_FOLDERS } from "../../src/lib/sample-library/sample-states.ts";
import { addressOf, everyRoute } from "./app-routes.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { emitFakeEvent } from "./fake-backend.ts";
import { expect, MEDIUM_MIN_WIDTH, test } from "./fixtures.ts";
import {
  expectNothingReal,
  REAL_NAMES,
  REAL_TAGS,
  turnOnScreenshotMode,
  withSampleCategoryNames,
} from "./screenshot-mode-names.ts";
import {
  sampleLibraryOn,
  serveSampleArt,
  settleOnceAnswered,
} from "./screens.ts";

const REPORT = "/settings/about/report";
const PREVIEW_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==";
const SERIES_WITH_EVERYTHING = 4;
const TABLET = { width: MEDIUM_MIN_WIDTH + 100, height: 1000 };
const RECENT_PROBE = "Quillmarsh Earlier Search";
const TYPED_PROBE = "Saltglass Typed Words";
/** Every sentence a capture can be refused with; none may be in a picture. */
const REFUSED = [
  "Close what’s open, then tap Capture.",
  "This screen can’t be captured while you’re editing.",
  "The screen was still changing. Try again.",
  "A screenshot isn’t available right now. You can still save the report.",
  "Couldn’t take a screenshot. Try again.",
];
const A_REFUSAL = new RegExp(REFUSED.join("|"), "u");

const RECENT = new RegExp(RECENT_PROBE, "u");
const TYPED = new RegExp(TYPED_PROBE, "u");

/** Everything a person's own library and history can put anywhere in a page, drawn or not: the sample's titles, books, summaries, people, tags, categories, folders and home folder, and a recent search. */
const NAMES: readonly RegExp[] = [...REAL_NAMES, ...REAL_TAGS, RECENT];

const FILLED_IN: Readonly<Record<string, string>> = {
  "[id]": sampleSeriesId(SERIES_WITH_EVERYTHING),
  "[volume]": "2",
  "[name]": encodeURIComponent("Author A"),
  "[book]": sampleBookId(SERIES_WITH_EVERYTHING, 1),
  "[...package]": "svelte",
  "[version]": "0.1.0",
};

/** A capture starts from Report a problem in a running app, so only screens a person can reach from there are swept. */
const SKIPPED: Readonly<Record<string, string>> = {
  "/[kit=kitPage]": "the kit page opens only in a development build",
  "/first-launch": "first launch is over before Report a problem can be opened",
};

/** Screens whose own fixed words look like the sample's names; they are still swept for what the person searched and typed. */
const APP_OWN_WORDS: Readonly<Record<string, string>> = {
  "/settings/library/folders":
    "the folder guide's examples are the app's own words, written like the sample library's names",
};

/** The screens a capture refuses with nothing open: the person is editing there, or it is the report the picture is for. */
const REFUSED_SCREENS: ReadonlySet<string> = new Set([
  "/series/[id]/edit",
  REPORT,
]);
/** What the app says when Capture is pressed on the report itself, which is also the capture bar's own hint. */
const NOT_ON_THE_REPORT = english.report_capture_started;
const REGEXP_SYNTAX = /[.*+?^${}()|[\]\\]/gu;

let captured: string[];
let finishCapture: () => void;
let shownPage: Page | undefined;
let isEngineOn: boolean;

function heldCaptures(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    setScreenshotMode: (on) => {
      const told = backend.setScreenshotMode(on);
      const page = shownPage;
      if (on !== isEngineOn && page !== undefined) {
        setTimeout(() => {
          void emitFakeEvent(page, "library-changed").catch(() => undefined);
        }, 0);
      }
      isEngineOn = on;
      return told;
    },
    captureProblemReportScreenshot: async (id) => {
      captured.push(id);
      await new Promise<void>((resolve) => {
        finishCapture = resolve;
      });
      return PREVIEW_PNG;
    },
  };
}

function captureButton(page: Page): Locator {
  return page.locator(
    "section[aria-label='Screenshot for the report'] button",
    { hasText: "Capture" },
  );
}

async function startCapturingThenOpen(
  page: Page,
  address: string,
): Promise<void> {
  await page.addInitScript((text) => {
    window.localStorage.setItem(
      "omnileaf.recentSearches",
      JSON.stringify([{ text, atMs: Date.now() }]),
    );
  }, RECENT_PROBE);
  await serveSampleArt(page);
  await page.goto(REPORT);
  await page.getByRole("button", { name: "Add a screenshot" }).click();
  await expect(captureButton(page)).toBeFocused();
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, address);
  await expect(page).toHaveURL((url) => url.pathname === address);
  await settleOnceAnswered(page);
}

/** Presses Capture through the DOM, as a press that reaches the control, and answers once the capture was either taken or refused. */
async function pressCapture(page: Page): Promise<"pictured" | "refused"> {
  await captureButton(page).dispatchEvent("click");
  const refused = page
    .locator("[data-notice-region]")
    .getByText(
      new RegExp(
        `${A_REFUSAL.source}|${NOT_ON_THE_REPORT.replaceAll(REGEXP_SYNTAX, String.raw`\$&`)}`,
        "u",
      ),
    );
  await expect
    .poll(async () => captured.length > 0 || (await refused.count()) > 0)
    .toBe(true);
  return captured.length > 0 ? "pictured" : "refused";
}

/** The picture must be taken, and nothing of the person's own may be anywhere in the page it is taken of: not drawn, not in an attribute, a background or hidden text. Typed words may stay in the page, blanked, but not drawn. */
async function expectPicturedWithNothingOwn(
  page: Page,
  where: string,
  names: readonly RegExp[],
): Promise<void> {
  expect(await pressCapture(page), `${where} was refused`).toBe("pictured");
  await expect(page.locator("body")).toHaveAttribute(
    "data-report-capture-active",
    /./u,
  );
  await expectNothingReal(page, where, names);
  const drawn = await page.evaluate(() => ({
    drawn: document.body.innerText,
    media: [
      ...document.querySelectorAll("img, picture, canvas, video, iframe"),
    ].filter(
      (element) =>
        getComputedStyle(element).visibility !== "hidden" &&
        element.getClientRects().length > 0,
    ).length,
    notices: [...document.querySelectorAll("[data-notice-region]")].filter(
      (region) => getComputedStyle(region).visibility !== "hidden",
    ).length,
  }));
  finishCapture();
  expect(
    {
      typed: TYPED.test(drawn.drawn),
      refusal: A_REFUSAL.test(drawn.drawn),
      media: drawn.media,
      notices: drawn.notices,
    },
    where,
  ).toEqual({ typed: false, refusal: false, media: 0, notices: 0 });
}

async function expectRefused(page: Page, where: string): Promise<void> {
  expect(await pressCapture(page), `${where} was pictured`).toBe("refused");
  expect(captured).toEqual([]);
}

test.describe(
  "A report's picture of every screen on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: heldCaptures(
        withSampleCategoryNames(sampleLibraryOn("android")),
      ),
    });

    test.beforeEach(({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      captured = [];
      finishCapture = () => undefined;
      shownPage = page;
      isEngineOn = false;
    });

    for (const route of everyRoute().filter((one) => !(one in SKIPPED))) {
      test(`${route} is pictured with nothing of the person's own, or refused`, async ({
        page,
      }) => {
        const address = addressOf(route, FILLED_IN);
        expect(
          address,
          `fill in ${route}'s address in FILLED_IN, or skip it with a reason`,
        ).toBeDefined();
        await startCapturingThenOpen(page, address ?? route);

        if (REFUSED_SCREENS.has(route)) {
          await expectRefused(page, route);
        } else {
          await expectPicturedWithNothingOwn(
            page,
            route,
            route in APP_OWN_WORDS ? [RECENT] : NAMES,
          );
        }
      });
    }

    test("skips only pages the app has", () => {
      expect(
        Object.keys(SKIPPED).filter((route) => !everyRoute().includes(route)),
      ).toEqual([]);
    });

    test("a search is pictured without the words typed into it", async ({
      page,
    }) => {
      await startCapturingThenOpen(page, "/search");
      await page.getByRole("searchbox").first().fill(TYPED_PROBE);
      await expect(page.getByText(TYPED_PROBE).first()).toBeAttached();

      await expectPicturedWithNothingOwn(page, "a typed search", NAMES);
    });

    test("a search is pictured without the words an input method is still composing, or the ones before them", async ({
      page,
    }) => {
      await startCapturingThenOpen(page, "/search");
      const field = page.getByRole("searchbox").first();
      await field.fill(TYPED_PROBE);
      await expect(page.getByText(TYPED_PROBE).first()).toBeAttached();
      await field.evaluate((input: HTMLInputElement) => {
        input.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true }),
        );
        input.value = `${input.value} more`;
        input.dispatchEvent(
          new InputEvent("input", { bubbles: true, isComposing: true }),
        );
      });
      await expect(
        page.getByText(`${TYPED_PROBE} more`).first(),
      ).toBeAttached();

      await expectPicturedWithNothingOwn(page, "a composed search", NAMES);
    });

    const OVERLAYS: readonly (readonly [
      string,
      string,
      (page: Page) => Promise<Locator>,
    ])[] = [
      [
        "a sheet",
        "/",
        async (page) => {
          await page.getByRole("button", { name: /^Sort and filter/u }).click();
          return page.getByRole("dialog", { name: "Sort and filter" });
        },
      ],
      [
        "a menu",
        `/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`,
        async (page) => {
          const name = await page
            .getByRole("heading", { level: 1 })
            .innerText();
          await page
            .getByRole("button", { name: `More for ${name}`, exact: true })
            .click();
          return page.getByRole("menu");
        },
      ],
      [
        "a dialog",
        "/",
        async (page) => {
          await page.keyboard.press("Control+k");
          return page.getByRole("dialog", { name: "Quick open" });
        },
      ],
      [
        "a confirm dialog",
        `/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}/edit`,
        async (page) => {
          await page
            .getByRole("main")
            .getByRole("textbox", { name: "Title" })
            .fill(TYPED_PROBE);
          await page
            .getByRole("button", { name: "Close", exact: true })
            .click();
          return page.getByRole("alertdialog");
        },
      ],
    ];

    for (const [kind, address, open] of OVERLAYS) {
      test(`refuses with ${kind} open and leaves it open`, async ({ page }) => {
        await startCapturingThenOpen(page, address);
        const overlay = await open(page);
        await expect(overlay).toBeVisible();

        await expectRefused(page, kind);

        await expect(overlay).toBeVisible();
      });
    }

    test("leaves an earlier refusal's notice out of the next picture", async ({
      page,
    }) => {
      await startCapturingThenOpen(page, "/");
      await page.getByRole("button", { name: /^Sort and filter/u }).click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      await expectRefused(page, "a sheet");
      await expect(page.getByText(A_REFUSAL)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();

      await expectPicturedWithNothingOwn(page, "after a refusal", NAMES);
    });
  },
);

test.describe(
  "A report's picture of a search on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({
      backend: heldCaptures(
        withSampleCategoryNames(sampleLibraryOn("android")),
      ),
      viewport: TABLET,
    });

    test.beforeEach(({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      captured = [];
      finishCapture = () => undefined;
      shownPage = page;
      isEngineOn = false;
    });

    test("pictures a search whose results are a list on the page", async ({
      page,
    }) => {
      await startCapturingThenOpen(page, "/search");
      const main = page.getByRole("main");
      await main
        .getByRole("searchbox", { name: "Search your library" })
        .fill("Sample");
      const results = main.getByRole("list", { name: "Series found" });
      await expect(results.getByRole("link").first()).toBeVisible();

      await expectPicturedWithNothingOwn(page, "a tablet's search", NAMES);
    });
  },
);

/** The folders the sample is counting and waiting to count, by name and place. */
const COUNTED_FOLDERS: readonly RegExp[] = [
  TROUBLED_FOLDERS.counting.name,
  TROUBLED_FOLDERS.counting.location,
  TROUBLED_FOLDERS.waiting.name,
  TROUBLED_FOLDERS.waiting.location,
].map((name) => new RegExp(name, "u"));

test.describe(
  "A report's picture of Settings › Library while folders are counted on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: heldCaptures(
        withSampleCategoryNames(
          sampleLibraryOn("android", { folders: "importing" }),
        ),
      ),
    });

    /** A spinner turns for as long as its folder counts, which no settle step can wait out, so it is held still as reduced motion does. */
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android report screenshots");
      captured = [];
      finishCapture = () => undefined;
      shownPage = page;
      isEngineOn = false;
      await page.emulateMedia({ reducedMotion: "reduce" });
    });

    test("refuses at once, saying the screen was still changing, and keeps capturing", async ({
      page,
    }) => {
      await startCapturingThenOpen(page, "/settings/library");
      await expect(page.getByText("Waiting to count")).toBeVisible();

      await expectRefused(page, "a folder being counted");

      await expect(
        page.getByText("The screen was still changing. Try again."),
      ).toBeVisible();
      await expect(captureButton(page)).toBeVisible();
      expect(isEngineOn).toBe(false);
    });

    test("names the counted folders with stand-ins in Screenshot mode", async ({
      page,
    }) => {
      await serveSampleArt(page);
      await turnOnScreenshotMode(page);
      await page.goto("/settings/library");
      await expect(page.getByText("Waiting to count")).toBeVisible();
      await settleOnceAnswered(page);

      await expectNothingReal(page, "counting folders", [
        ...NAMES,
        ...COUNTED_FOLDERS,
      ]);
    });
  },
);
