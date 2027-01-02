import type { Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import {
  accessibilityViolations,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import {
  leaveBookmarkNotes,
  openBookmarkNotes,
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

async function openReader(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
}

async function clickReaderControl(page: Page, control: Locator): Promise<void> {
  const showControls = page.getByRole("button", { name: "Show the controls" });
  await expect(showControls.or(control).first()).toBeVisible();
  if (await showControls.isVisible()) {
    await showControls.click();
  }
  await pressControl(control);
}

async function openSettings(page: Page): Promise<void> {
  await clickReaderControl(
    page,
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Controls");
}

function orientationIn(page: Page): ReaderChoice {
  return new ReaderChoice(page.locator("[data-reader-settings]"), {
    field: "Orientation",
    group: "Orientation preference",
  });
}

test.describe("reader orientation on Android", () => {
  const requests: string[] = [];
  const closedBooks: string[] = [];
  let supported = true;
  let probes = 0;
  let nextSystemTurn: Promise<null> | undefined;
  let nextBookReady: Promise<undefined> | undefined;
  let nextBookOpenings = 0;
  let portrait = Promise.withResolvers<null>();

  test.use({
    backend: {
      ...readerBackend(onPlatform("android").backend),
      openBook: async (id) => {
        if (id !== NEXT_BOOK.id) {
          return { ...readerBook(NOT_STARTED), bookmarkedPages: [] };
        }
        nextBookOpenings++;
        await nextBookReady;
        return { ...readerBook(NOT_STARTED), id, title: NEXT_BOOK.title };
      },
      closeBook: (id) => {
        closedBooks.push(id);
        return null;
      },
      screenOrientationSupported: () => {
        probes++;
        return supported;
      },
      orientScreen: (orientation) => {
        requests.push(orientation);
        if (orientation === "followDevice" && nextSystemTurn !== undefined) {
          const answer = nextSystemTurn;
          nextSystemTurn = undefined;
          return answer;
        }
        return orientation === "portrait" ? portrait.promise : null;
      },
    },
  });

  test.beforeEach(() => {
    requests.length = 0;
    closedBooks.length = 0;
    supported = true;
    probes = 0;
    nextSystemTurn = undefined;
    nextBookReady = undefined;
    nextBookOpenings = 0;
    portrait = Promise.withResolvers<null>();
  });

  test("updates lock availability and keeps focus during resize while settings stay open", async ({
    page,
  }) => {
    supported = false;
    await page.setViewportSize({ width: 390, height: 844 });
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await expect(orientation.control).toHaveCount(0);

    supported = true;
    await page.setViewportSize({ width: 392, height: 844 });
    const landscape = orientation.showing("Landscape");
    await orientation.choose("Landscape");
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(landscape).toBeFocused();
    await expect(landscape).toBeVisible();
    await page.setViewportSize({ width: 394, height: 844 });
    await expect(landscape).toBeFocused();

    supported = false;
    await page.setViewportSize({ width: 396, height: 844 });
    await expect(orientation.control).toHaveCount(0);
    const unavailable = page.getByText(
      "Orientation preferences are unavailable in this window.",
    );
    await expect(unavailable).toBeFocused();
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);

    supported = true;
    await page.setViewportSize({ width: 398, height: 844 });
    const system = orientation.showing("System");
    await expect(system).toBeVisible();
    await expect(system).toBeFocused();
  });

  test("returns focus to the reader when another setting was focused during resize", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReader(page);
    await openSettings(page);
    const keepAwake = page.getByRole("switch", { name: "Keep the screen on" });
    await keepAwake.focus();
    await expect(keepAwake).toBeFocused();

    await page.setViewportSize({ width: 844, height: 390 });

    await expect(
      page.getByRole("complementary", { name: "Reading settings" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });

  test("keeps the choice and its availability current while Bookmark notes is open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    const landscape = orientation.showing("Landscape");
    await orientation.choose("Landscape");
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);

    await openBookmarkNotes(page);
    await expect(orientation.control).toHaveCount(0);
    await leaveBookmarkNotes(page, "Controls");
    await expect(landscape).toBeVisible();

    await openBookmarkNotes(page);
    supported = false;
    await page.setViewportSize({ width: 392, height: 844 });
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);
    await leaveBookmarkNotes(page, "Controls");
    await expect(
      page.getByText("Orientation preferences are unavailable in this window."),
    ).toBeVisible();
  });

  test("checks availability when settings reopen without a resize", async ({
    page,
  }) => {
    supported = false;
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await expect(orientation.control).toHaveCount(0);
    await page.keyboard.press("Escape");

    supported = true;
    await openSettings(page);

    await expect(orientation.showing("System")).toBeVisible();
  });

  test("supports keyboard choices in the menu and has accessible orientation feedback", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    const pending = page
      .locator("[data-reader-orientation]")
      .getByRole("status");
    await expect(pending).toBeEmpty();
    await expect(orientation.control).toHaveAccessibleDescription(
      "Until you leave the reader. Your device may override it.",
    );

    await orientation.showing("System").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(orientation.showing("Portrait")).toBeFocused();
    await expect(pending).toHaveText("Requesting orientation…");
    expect(await accessibilityViolations(page)).toEqual([]);
    portrait.resolve(null);
    await expect(pending).toBeEmpty();
    await expect(orientation.showing("Portrait")).toBeFocused();
    expect(requests).toEqual(["followDevice", "portrait"]);
  });

  test("supports keyboard choices on a phone held sideways and has accessible orientation feedback", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    const system = orientation.showing("System");
    const pending = page
      .locator("[data-reader-orientation]")
      .getByRole("status");
    await expect(pending).toBeAttached();
    await expect(pending).toBeEmpty();
    await expect(orientation.control).toHaveAccessibleDescription(
      "Until you leave the reader. Your device may override it.",
    );

    await system.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(orientation.showing("Portrait")).toBeFocused();
    await expect(pending).toHaveText("Requesting orientation…");
    portrait.resolve(null);
    await expect(pending).toBeEmpty();

    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(system).toBeFocused();
    await expect(system).toBeVisible();
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "followDevice"]);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("keeps the page and choice through a resize and restores the app policy on exit", async ({
    page,
  }) => {
    await openReader(page);
    const slider = page.getByRole("slider", { name: "Page" });
    await expect(slider).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await openSettings(page);
    const orientation = orientationIn(page);
    await expect(orientation.showing("System")).toBeVisible();

    await orientation.choose("Landscape");
    await expect(orientation.showing("Landscape")).toBeVisible();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(orientation.control).toHaveCount(0);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await openSettings(page);
    await expect(orientation.showing("Landscape")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(orientation.control).toHaveCount(0);
    await clickReaderControl(
      page,
      page.getByRole("link", { name: /^Back to Sample Series/ }),
    );
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "portraitOnPhones"]);
  });

  test("keeps an explicit preference on the way to the next chapter", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await orientation.choose("Landscape");
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(orientation.control).toHaveCount(0);

    await clickReaderControl(
      page,
      page.getByRole("link", { name: `Next chapter: ${NEXT_BOOK.title}` }),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: NEXT_BOOK.title }),
    ).toBeAttached();
    await openSettings(page);

    await expect(orientation.showing("Landscape")).toBeVisible();
    expect(requests).toEqual(["followDevice", "landscape"]);
  });

  test("holds an explicit preference while the next chapter opens and releases it when that is cancelled", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookReady = opening.promise;
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await orientation.choose("Landscape");
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(orientation.control).toHaveCount(0);

    await clickReaderControl(
      page,
      page.getByRole("link", { name: `Next chapter: ${NEXT_BOOK.title}` }),
    );
    await expect.poll(() => nextBookOpenings).toBe(1);
    expect(requests).toEqual(["followDevice", "landscape"]);

    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/\/read\//u);
    const released = ["followDevice", "landscape", "portraitOnPhones"];
    await expect.poll(() => requests).toEqual(released);

    opening.resolve(undefined);
    await expect.poll(() => closedBooks).toContain(NEXT_BOOK.id);
    expect(requests).toEqual(released);
  });

  test("serializes rapid choices and keeps the latest selection after a stale failure", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await orientation.choose("Portrait");
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);

    await orientation.choose("Landscape");
    expect(requests).toEqual(["followDevice", "portrait"]);
    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "landscape"]);
    await expect(orientation.showing("Landscape")).toBeVisible();
    await expect(
      page.getByText("Couldn’t set the orientation preference."),
    ).toHaveCount(0);
  });
  test("restores the last applied choice if a turn fails", async ({ page }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await orientation.choose("Portrait");
    await expect(page.getByText("Requesting orientation…")).toBeVisible();

    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Couldn’t set the orientation preference." }),
    ).toBeVisible();
    await expect(orientation.showing("System")).toBeVisible();
  });

  test("accepts a System request when the window no longer supports locking", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await expect(orientation.showing("System")).toBeVisible();
    const probesBeforeLandscape = probes;
    await orientation.choose("Landscape");
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);

    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);
    supported = false;
    await orientation.choose("System");

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);
    await expect(orientation.control).toHaveCount(0);
    await expect(
      page.getByText("Couldn’t set the orientation preference."),
    ).toHaveCount(0);
  });

  test("releases Landscape when a pending System request fails during support loss", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    const system = orientation.showing("System");
    await expect(system).toBeVisible();
    const probesBeforeLandscape = probes;
    await orientation.choose("Landscape");
    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);

    const systemTurn = Promise.withResolvers<null>();
    nextSystemTurn = systemTurn.promise;
    await orientation.choose("System");
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);
    supported = false;
    await page.setViewportSize({ width: 392, height: 844 });
    const unavailable = page.getByText(
      "Orientation preferences are unavailable in this window.",
    );
    await expect(unavailable).toBeFocused();

    systemTurn.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice", "followDevice"]);
    supported = true;
    await page.setViewportSize({ width: 394, height: 844 });
    await expect(system).toBeVisible();
    await expect(system).toBeFocused();
    await expect(
      page.getByText("Couldn’t set the orientation preference."),
    ).toHaveCount(0);
    expect(requests).toEqual([
      "followDevice",
      "landscape",
      "followDevice",
      "followDevice",
    ]);
  });

  test("does not retry a failed automatic release on every unsupported resize", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await expect(orientation.showing("System")).toBeVisible();
    const probesBeforeLandscape = probes;
    await orientation.choose("Landscape");
    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);

    const release = Promise.withResolvers<null>();
    nextSystemTurn = release.promise;
    supported = false;
    await page.setViewportSize({ width: 392, height: 844 });
    await expect(orientation.control).toHaveCount(0);
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);
    release.reject(
      new CommandFailure({ code: "internal", message: "release failed" }),
    );

    const probesBeforeResize = probes;
    await page.setViewportSize({ width: 394, height: 844 });
    await expect.poll(() => probes).toBeGreaterThan(probesBeforeResize);
    expect(requests).toEqual(["followDevice", "landscape", "followDevice"]);

    supported = true;
    await page.setViewportSize({ width: 396, height: 844 });
    await expect(orientation.showing("System")).toBeVisible();
  });

  test("restores the app policy after a pending turn and skips the abandoned choice", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = orientationIn(page);
    await orientation.choose("Portrait");
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);
    await orientation.choose("Landscape");

    await page.keyboard.press("Escape");
    await expect(orientation.control).toHaveCount(0);
    await clickReaderControl(
      page,
      page.getByRole("link", { name: /^Back to Sample Series/ }),
    );
    await expect(page).not.toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
    portrait.resolve(null);

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "portraitOnPhones"]);
  });
});

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`reader orientation on ${platform}`, () => {
    test.use({ backend: readerBackend(onPlatform(platform).backend) });

    test("omits the orientation control", async ({ page }) => {
      await openReader(page);
      await openSettings(page);

      await expect(page.getByText(/^Orientation( preference)?$/)).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("switch", { name: "Keep the screen on" }),
      ).toBeVisible();
    });
  });
}

test.describe("reader orientation on an iPhone and iPad", () => {
  const requests: string[] = [];
  let supported = true;

  testOnlyInItsWebview("ios");
  test.use({
    backend: {
      ...readerBackend(onPlatform("ios").backend),
      screenOrientationSupported: () => supported,
      orientScreen: (orientation) => {
        requests.push(orientation);
        return null;
      },
    },
  });

  test.beforeEach(() => {
    requests.length = 0;
    supported = true;
  });

  test("holds the way chosen in the iPhone's Orientation row until the book is left", async ({
    page,
  }) => {
    test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "iPhones only");
    await openReader(page);
    await openSettings(page);
    const row = page.getByRole("combobox", {
      name: "Orientation",
      exact: true,
    });
    await expect(row).toHaveText("System");
    await expect(page.getByText("Until you leave the reader.")).toHaveCount(0);
    await expect(
      page.locator("[data-reader-orientation] [data-slot=setting-row]"),
    ).toHaveCSS("border-top-width", "0px");

    await row.click();
    await expect(page.getByRole("option")).toHaveText([
      "System",
      "Portrait",
      "Landscape",
    ]);
    await page.getByRole("option", { name: "Portrait" }).click();

    await expect(row).toHaveText("Portrait");
    expect(requests).toEqual(["followDevice", "portrait"]);
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(row).toHaveCount(0);
    await clickReaderControl(
      page,
      page.getByRole("link", { name: /^Back to Sample Series/ }),
    );
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "portraitOnPhones"]);
  });

  test("leaves the row out where the screen can't be held, with no room kept for it", async ({
    page,
  }) => {
    supported = false;
    await openReader(page);
    await openSettings(page);

    await expect(
      page.getByRole("switch", { name: "Keep the screen on" }),
    ).toBeVisible();
    await expect(page.locator("[data-reader-orientation]")).toHaveCount(0);
  });
});
