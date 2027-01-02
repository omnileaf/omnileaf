import type { Locator, Page } from "@playwright/test";

import type {
  LastSeen,
  VersionNotes,
  WhatsNew,
  WhatsNewNotice,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  FAKE_APP_VERSION,
  onPlatform,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";

const ABOUT_PAGE = "/settings/about";
const WHATS_NEW_PAGE = "/settings/about/whats-new";
const SEEN_KEY = "omnileaf.whatsNewSeen";
const EARLIER_VERSION = "1.2.2";
const LARGE = 2;
const DIALOG_WIDTH = 480;

const INSTALLED: VersionNotes = {
  version: FAKE_APP_VERSION,
  entries: [
    {
      kind: "fix",
      summary: "A file opened from the file manager shows at once",
    },
    { kind: "feat", summary: "Series pages show their sections as tabs" },
    { kind: "feat", summary: "Search remembers the filters you used last" },
    { kind: "perf", summary: "Covers load sooner in a large library" },
  ],
};

const NOTES: WhatsNew = {
  installed: INSTALLED,
  earlier: [
    {
      version: EARLIER_VERSION,
      entries: [{ kind: "fix", summary: "Covers no longer flicker" }],
    },
    {
      version: "1.2.0",
      entries: [{ kind: "feat", summary: "Read comics from your folders" }],
    },
  ],
};

function noticeAfter(lastSeen: LastSeen): WhatsNewNotice {
  return lastSeen.kind === "version" && lastSeen.version === FAKE_APP_VERSION
    ? { kind: "nothing" }
    : { kind: "show", notes: INSTALLED };
}

function updated(base: FakeBackend): FakeBackend {
  return { ...base, whatsNew: () => NOTES, whatsNewNotice: noticeAfter };
}

function dialog(page: Page): Locator {
  return page.getByRole("dialog", {
    name: `What’s new in ${FAKE_APP_VERSION}`,
  });
}

function aboutRow(page: Page): Locator {
  return page.getByRole("main").getByRole("link", { name: /^What’s new/ });
}

function library(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "Library" });
}

async function seenVersion(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), SEEN_KEY);
}

async function textStart(words: Locator): Promise<number> {
  return words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().x;
  });
}

for (const platform of ["linux", "windows"] as const) {
  test.describe(`What’s new on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use({
      backend: updated(onPlatform(platform).backend),
      viewport: { width: 1280, height: 800 },
    });

    test("shows a new version's notes by kind in the middle of the window", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        dialog(page).getByRole("region", { name: "New" }).getByRole("listitem"),
      ).toHaveText([
        "Series pages show their sections as tabs",
        "Search remembers the filters you used last",
      ]);
      await expect(dialog(page).getByRole("heading", { level: 3 })).toHaveText([
        "New",
        "Faster",
        "Fixed",
      ]);
      const box = await boxOf(dialog(page));
      expect(box.width).toBe(DIALOG_WIDTH);
      expect(box.x).toBe((1280 - DIALOG_WIDTH) / 2);
    });

    for (const [how, close] of [
      [
        "Got it",
        (page: Page) =>
          dialog(page).getByRole("button", { name: "Got it" }).click(),
      ],
      ["Escape", (page: Page) => page.keyboard.press("Escape")],
      ["a click outside", (page: Page) => page.mouse.click(5, 5)],
    ] as const) {
      test(`shows the notes once, closed with ${how}`, async ({ page }) => {
        await page.goto("/");
        await expect(dialog(page)).toBeVisible();
        await close(page);
        await expect(dialog(page)).toHaveCount(0);
        expect(await seenVersion(page)).toBe(FAKE_APP_VERSION);

        await page.reload();

        await expect(library(page)).toBeVisible();
        await expect(dialog(page)).toHaveCount(0);
      });
    }

    test("opens every change in the app from See all changes", async ({
      page,
    }) => {
      await page.goto("/");

      await dialog(page)
        .getByRole("button", { name: "See all changes" })
        .click();

      await expect(page).toHaveURL(WHATS_NEW_PAGE);
      await expect(
        page.getByRole("heading", { level: 1, name: "What’s new" }),
      ).toBeVisible();
      expect(await seenVersion(page)).toBe(FAKE_APP_VERSION);
    });

    test("keeps both buttons in sight and lets the keyboard scroll the notes in a small window with the largest text", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 600 });
      await setTextScale(page, LARGE);
      await page.goto("/");

      const box = await boxOf(dialog(page));
      expect(box.x).toBeGreaterThan(0);
      expect(box.x + box.width).toBeLessThan(viewportOf(page).width);
      for (const name of ["See all changes", "Got it"]) {
        await expect(dialog(page).getByRole("button", { name })).toBeInViewport(
          { ratio: 1 },
        );
      }
      expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
      const last = dialog(page).getByRole("listitem").last();
      await expect(last).not.toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Tab");
      await page.keyboard.press("End");
      await expect(last).toBeInViewport({ ratio: 1 });
    });

    test("opens this version's notes from About, each kind on a card of its own", async ({
      page,
    }) => {
      await page.goto(ABOUT_PAGE);
      await expect(aboutRow(page)).toContainText(
        `Notes for ${FAKE_APP_VERSION} and earlier`,
      );

      await aboutRow(page).click();

      await expect(page).toHaveURL(WHATS_NEW_PAGE);
      await expect(
        page.getByRole("main").getByRole("heading", { level: 2 }),
      ).toHaveText([
        `New in ${FAKE_APP_VERSION}`,
        `Faster in ${FAKE_APP_VERSION}`,
        `Fixed in ${FAKE_APP_VERSION}`,
        "Earlier versions",
      ]);
      const card = page.getByRole("region", {
        name: `New in ${FAKE_APP_VERSION}`,
      });
      const heading = card.getByRole("heading");
      expect(await textStart(card.getByRole("listitem").first())).toBeCloseTo(
        await textStart(heading),
        0,
      );
      expect((await boxOf(heading)).y).toBeGreaterThanOrEqual(
        (await boxOf(card)).y,
      );
    });

    test("opens an earlier version's notes, and the trail leads back", async ({
      page,
    }) => {
      await page.goto(WHATS_NEW_PAGE);

      await page
        .getByRole("region", { name: "Earlier versions" })
        .getByRole("link", { name: /^1\.2\.2/ })
        .click();

      await expect(page).toHaveURL(`${WHATS_NEW_PAGE}/${EARLIER_VERSION}`);
      await expect(
        page
          .getByRole("region", { name: `Fixed in ${EARLIER_VERSION}` })
          .getByRole("listitem"),
      ).toHaveText(["Covers no longer flicker"]);
      await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "What’s new" })
        .click();
      await expect(page).toHaveURL(WHATS_NEW_PAGE);
    });

    for (const width of [360, 840]) {
      test(`keeps the notes inside a window ${String(width)} wide with the largest text`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await setTextScale(page, LARGE);

        await page.goto(WHATS_NEW_PAGE);

        await expect(
          page.getByRole("region", { name: "Earlier versions" }),
        ).toBeVisible();
        expect(await sidewaysOverflow(page, "main")).toEqual([]);
      });
    }

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/");
        await expect(dialog(page)).toBeVisible();
        expect(await accessibilityViolations(page)).toEqual([]);

        await page.goto(WHATS_NEW_PAGE);
        await expect(
          page.getByRole("region", { name: "Earlier versions" }),
        ).toBeVisible();
        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  });
}

test.describe("What’s new on macos", () => {
  testOnlyInItsWebview("macos");
  test.use({ backend: updated(onPlatform("macos").backend) });

  test("stays away for now", async ({ page }) => {
    await page.goto("/");
    await expect(library(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    await page.goto(ABOUT_PAGE);
    await expect(
      page.getByRole("main").getByRole("link", { name: /^Report a problem/ }),
    ).toBeVisible();
    await expect(aboutRow(page)).toHaveCount(0);
  });
});
