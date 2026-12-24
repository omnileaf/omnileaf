import type { Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import {
  accessibilityViolations,
  expect,
  onPlatform,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NEXT_BOOK,
  NOT_STARTED,
  readerBackend,
  readerBook,
  servePages,
  waitForTheBook,
} from "./reader-book.ts";
import {
  leaveBookmarkNotes,
  openBookmarkNotes,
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
  await control.click();
}

async function openSettings(page: Page): Promise<void> {
  await clickReaderControl(
    page,
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await showReadingSettingsTab(page, "Controls");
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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await expect(group).toHaveCount(0);

    supported = true;
    await page.setViewportSize({ width: 392, height: 844 });
    const landscape = group.getByRole("radio", { name: "Landscape" });
    await landscape.click();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(landscape).toBeFocused();
    await expect(landscape).toBeChecked();
    await page.setViewportSize({ width: 394, height: 844 });
    await expect(landscape).toBeFocused();

    supported = false;
    await page.setViewportSize({ width: 396, height: 844 });
    await expect(group).toHaveCount(0);
    const unavailable = page.getByText(
      "Orientation preferences are unavailable in this window.",
    );
    await expect(unavailable).toBeFocused();
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);

    supported = true;
    await page.setViewportSize({ width: 398, height: 844 });
    const system = group.getByRole("radio", { name: "System" });
    await expect(system).toBeChecked();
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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    const landscape = group.getByRole("radio", { name: "Landscape" });
    await landscape.click();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);

    await openBookmarkNotes(page);
    await expect(group).toHaveCount(0);
    await leaveBookmarkNotes(page, "Controls");
    await expect(landscape).toBeChecked();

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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await expect(group).toHaveCount(0);
    await page.keyboard.press("Escape");

    supported = true;
    await openSettings(page);

    await expect(group.getByRole("radio", { name: "System" })).toBeChecked();
  });

  test("supports keyboard choices and has accessible orientation feedback", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    const system = group.getByRole("radio", { name: "System" });
    const pending = group.locator("..").getByRole("status");
    await expect(pending).toBeAttached();
    await expect(pending).toBeEmpty();
    await expect(group).toHaveAccessibleDescription(
      "Your device may override this preference.",
    );

    await system.focus();
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("radio", { name: "Portrait" })).toBeFocused();
    await expect(pending).toHaveText("Requesting orientation…");
    portrait.resolve(null);
    await expect(pending).toBeEmpty();

    await page.keyboard.press("ArrowLeft");
    await expect(system).toBeFocused();
    await expect(system).toBeChecked();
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
    const orientation = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await expect(
      orientation.getByRole("radio", { name: "System" }),
    ).toBeChecked();

    await orientation.getByRole("radio", { name: "Landscape" }).click();
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await openSettings(page);
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();

    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await group.getByRole("radio", { name: "Landscape" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(group).toHaveCount(0);

    await clickReaderControl(
      page,
      page.getByRole("link", { name: `Next chapter: ${NEXT_BOOK.title}` }),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: NEXT_BOOK.title }),
    ).toBeAttached();
    await openSettings(page);

    await expect(group.getByRole("radio", { name: "Landscape" })).toBeChecked();
    expect(requests).toEqual(["followDevice", "landscape"]);
  });

  test("holds an explicit preference while the next chapter opens and releases it when that is cancelled", async ({
    page,
  }) => {
    const opening = Promise.withResolvers<undefined>();
    nextBookReady = opening.promise;
    await openReader(page);
    await openSettings(page);
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await group.getByRole("radio", { name: "Landscape" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(group).toHaveCount(0);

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
    const orientation = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);

    await orientation.getByRole("radio", { name: "Landscape" }).click();
    expect(requests).toEqual(["followDevice", "portrait"]);
    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "landscape"]);
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();
    await expect(
      page.getByText("Couldn’t set the orientation preference."),
    ).toHaveCount(0);
  });
  test("restores the last applied choice if a turn fails", async ({ page }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect(page.getByText("Requesting orientation…")).toBeVisible();

    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Couldn’t set the orientation preference." }),
    ).toBeVisible();
    await expect(
      orientation.getByRole("radio", { name: "System" }),
    ).toBeChecked();
  });

  test("accepts a System request when the window no longer supports locking", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await expect(
      orientation.getByRole("radio", { name: "System" }),
    ).toBeChecked();
    const probesBeforeLandscape = probes;
    await orientation.getByRole("radio", { name: "Landscape" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);

    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);
    supported = false;
    await orientation.getByRole("radio", { name: "System" }).click();

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "followDevice"]);
    await expect(orientation).toHaveCount(0);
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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    const system = group.getByRole("radio", { name: "System" });
    await expect(system).toBeChecked();
    const probesBeforeLandscape = probes;
    await group.getByRole("radio", { name: "Landscape" }).click();
    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);

    const systemTurn = Promise.withResolvers<null>();
    nextSystemTurn = systemTurn.promise;
    await system.click();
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
    await expect(system).toBeChecked();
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
    const group = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await expect(group.getByRole("radio", { name: "System" })).toBeChecked();
    const probesBeforeLandscape = probes;
    await group.getByRole("radio", { name: "Landscape" }).click();
    await expect.poll(() => probes).toBeGreaterThan(probesBeforeLandscape);

    const release = Promise.withResolvers<null>();
    nextSystemTurn = release.promise;
    supported = false;
    await page.setViewportSize({ width: 392, height: 844 });
    await expect(group).toHaveCount(0);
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
    await expect(group.getByRole("radio", { name: "System" })).toBeChecked();
  });

  test("restores the app policy after a pending turn and skips the abandoned choice", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", {
      name: "Orientation preference",
    });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);
    await orientation.getByRole("radio", { name: "Landscape" }).click();

    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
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

      await expect(
        page.getByText("Orientation preference", { exact: true }),
      ).toHaveCount(0);
    });
  });
}
