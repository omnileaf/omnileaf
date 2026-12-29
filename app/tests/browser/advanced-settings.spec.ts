import type { Locator, Page } from "@playwright/test";

import type {
  CrashReportOffer,
  InterfaceError,
  Platform,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";

type Look = "phone" | "touchPane" | "desktop";

const LOOKS = {
  phone: {
    title: "16px",
    group: "13px",
    noteTitle: "15px",
    rowMin: 64,
    icon: 20,
    play: 18,
    gap: 24,
  },
  touchPane: {
    title: "16px",
    group: "14px",
    noteTitle: "14px",
    rowMin: 64,
    icon: 20,
    play: 18,
    gap: 24,
  },
  desktop: {
    title: "15px",
    group: "13px",
    noteTitle: "14px",
    rowMin: 56,
    icon: 18,
    play: 16,
    gap: 20,
  },
} satisfies Record<Look, unknown>;

const IOS_ROW_TITLE = "17px";
const OUTLINES = 2;
const TILE = 36;
const DIALOG_WIDTH = 420;
const DIALOG_BUTTON_HEIGHT = 36;
const SHEET_BUTTON_HEIGHT = 52;
const SHEET_INSET = 20;

const PANIC_REPORT: CrashReportOffer = {
  details: "Omnileaf 1.2.3 on Linux\nPanic: a crash test panicked on purpose\n",
  origin: "panic",
};

const INTERFACE_ERROR =
  "InterfaceErrorTest: a crash test in Settings › Advanced threw on purpose";

interface Calls {
  saved: CrashReportOffer | null;
  panics: number;
  crashes: number;
  interfaceErrors: InterfaceError[];
}

function developmentBuild(platform: Platform, calls: Calls): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => ({ ...fakeAppInfo(platform), isDevelopmentBuild: true }),
    panicInCore: () => {
      calls.panics += 1;
      calls.saved = PANIC_REPORT;
      return null;
    },
    crashAndQuit: () => {
      calls.crashes += 1;
      return null;
    },
    offerSavedCrashReport: () => calls.saved,
    offerInterfaceErrorReport: (error) => {
      calls.interfaceErrors.push(error);
      return { details: error.message, origin: "interface" };
    },
  };
}

function freshCalls(): Calls {
  return { saved: null, panics: 0, crashes: 0, interfaceErrors: [] };
}

function lookOf(page: Page, platform: Platform): Look {
  if (platform === "linux") {
    return "desktop";
  }
  return viewportOf(page).width < MEDIUM_MIN_WIDTH ? "phone" : "touchPane";
}

function sectionLinks(page: Page): Locator {
  return page.locator('a[href^="/settings/"]').filter({ visible: true });
}

function showsSummaries(page: Page, platform: Platform): boolean {
  const besideFrom =
    platform === "linux" ? MEDIUM_MIN_WIDTH : EXPANDED_MIN_WIDTH;
  return viewportOf(page).width < besideFrom;
}

function advancedRow(page: Page): Locator {
  return page.getByRole("main").getByRole("link", { name: /^Advanced/ });
}

function crashTests(page: Page): Locator {
  return page.getByRole("region", { name: "Crash reports" });
}

const CRASH_TEST_TITLES = [
  "Panic in the core",
  "Throw an interface error",
  "Crash and quit",
] as const;

function crashTest(page: Page, name: string): Locator {
  return crashTests(page).getByRole("button", { name });
}

function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

async function openCrashQuestion(page: Page): Promise<Locator> {
  await crashTest(page, "Crash and quit").click();
  const dialog = page.getByRole("alertdialog", { name: "Crash Omnileaf now?" });
  await expect(dialog).toBeVisible();
  await settle(dialog);
  return dialog;
}

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`in a development build on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    const calls = freshCalls();

    test.use({ backend: developmentBuild(platform, calls) });

    test.beforeEach(() => {
      Object.assign(calls, freshCalls());
    });

    test("lists Advanced just above About", async ({ page }) => {
      await page.goto("/settings");
      await expect(
        sectionLinks(page).filter({ hasText: "About" }).first(),
      ).toBeVisible();

      const names = (await sectionLinks(page).allInnerTexts()).map((name) =>
        name.trim(),
      );
      const advanced = names.findIndex((name) => name.startsWith("Advanced"));

      expect(names[advanced + 1]).toMatch(/^About/);
    });

    test("gives Advanced no summary", async ({ page }) => {
      test.skip(
        !showsSummaries(page, platform),
        "settings opens its first section beside the list",
      );
      await page.goto("/settings");

      const advanced = advancedRow(page);

      await expect(advanced).toHaveText("Advanced");
    });

    test("heads the page Advanced, under a note that it never ships", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      await expect(
        page.getByRole("heading", { level: 1, name: "Advanced" }),
      ).toBeVisible();
      await expect(page.getByRole("note")).toContainText(
        "These tools are only in development builds and never ship.",
      );
    });

    test("sizes the note, the group title and each crash test for the screen", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");
      const look = LOOKS[lookOf(page, platform)];
      const list = await boxOf(crashTests(page).getByRole("list"));

      await expect(crashTests(page).getByRole("button")).toHaveCount(
        CRASH_TEST_TITLES.length,
      );
      for (const title of CRASH_TEST_TITLES) {
        const row = crashTest(page, title);
        const box = await boxOf(row);
        const tile = await boxOf(row.locator("span[aria-hidden]").first());
        const icons = row.locator("svg, [data-icon]");

        expect(box.width).toBeCloseTo(
          platform === "ios" ? list.width : list.width - OUTLINES,
          0,
        );
        expect(box.height).toBeGreaterThanOrEqual(look.rowMin);
        expect([tile.width, tile.height]).toEqual([TILE, TILE]);
        expect((await boxOf(icons.first())).width).toBe(look.icon);
        expect((await boxOf(icons.last())).width).toBe(look.play);
        expect(
          await styleOf(row.getByText(title, { exact: true }), "font-size"),
        ).toBe(platform === "ios" ? IOS_ROW_TITLE : look.title);
      }
      expect(
        await styleOf(crashTests(page).getByRole("heading"), "font-size"),
      ).toBe(platform === "ios" ? IOS_ROW_TITLE : look.group);
      expect(
        await styleOf(
          page
            .getByRole("note")
            .getByText("Development build", { exact: true }),
          "font-size",
        ),
      ).toBe(look.noteTitle);
    });

    test("spaces the note and the crash tests apart", async ({ page }) => {
      await page.goto("/settings/advanced");
      const look = LOOKS[lookOf(page, platform)];

      const note = await boxOf(page.getByRole("note"));
      const group = await boxOf(crashTests(page));

      expect(group.y - (note.y + note.height)).toBeCloseTo(look.gap, 0);
    });

    test("marks Crash and quit in the danger colours", async ({ page }) => {
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/settings/advanced");
      const crash = crashTest(page, "Crash and quit");
      const panic = crashTest(page, "Panic in the core");

      const crashTile = crash.locator("span[aria-hidden]").first();
      const panicTile = panic.locator("span[aria-hidden]").first();

      expect(await styleOf(crashTile, "background-color")).toBe(
        await tokenColour(page, "--color-danger-soft"),
      );
      expect(
        await styleOf(crash.locator("svg, [data-icon]").last(), "color"),
      ).toBe(await tokenColour(page, "--color-danger"));
      expect(await styleOf(panicTile, "background-color")).toBe(
        await tokenColour(page, "--color-chip"),
      );
    });

    test("offers the report of a panic in the core straight away", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      await crashTest(page, "Panic in the core").click();

      await expect(page.getByRole("alertdialog")).toContainText(
        "Panic: a crash test panicked on purpose",
      );
      expect(calls.panics).toBe(1);
    });

    test("offers the report of an interface error straight away", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      await crashTest(page, "Throw an interface error").click();

      await expect(page.getByRole("alertdialog")).toContainText(
        INTERFACE_ERROR,
      );
      expect(calls.interfaceErrors.map((error) => error.message)).toEqual([
        INTERFACE_ERROR,
      ]);
    });

    test("crashes and quits only once asked and confirmed", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");
      const dialog = await openCrashQuestion(page);
      expect(calls.crashes).toBe(0);

      await dialog.getByRole("button", { name: "Crash and quit" }).click();

      await expect(dialog).toBeHidden();
      await expect.poll(() => calls.crashes).toBe(1);
    });

    test("names the version and the development build in the crash question", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      const dialog = await openCrashQuestion(page);

      await expect(dialog).toContainText("1.2.3 · Development build");
      await expect(dialog.locator("img")).toHaveCount(1);
      expect((await boxOf(dialog.locator("img"))).width).toBe(TILE);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`the page has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/settings/advanced");
        await expect(crashTests(page).getByRole("button")).toHaveCount(3);

        const violations = await accessibilityViolations(page);

        expect(violations).toEqual([]);
      });

      test(`the crash question has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/settings/advanced");
        await openCrashQuestion(page);

        const violations = await accessibilityViolations(page);

        expect(violations).toEqual([]);
      });
    }
  });
}

test.describe("the crash question on a screen with room for a dialog", () => {
  test.use({ backend: developmentBuild("linux", freshCalls()) });
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) < MEDIUM_MIN_WIDTH,
    "screens with room for a dialog",
  );

  test("is a 420px card with Cancel and Crash and quit side by side at equal widths", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const dialog = await openCrashQuestion(page);

    const card = await boxOf(dialog);
    const cancel = await boxOf(dialog.getByRole("button", { name: "Cancel" }));
    const crash = await boxOf(
      dialog.getByRole("button", { name: "Crash and quit" }),
    );

    expect(card.width).toBe(DIALOG_WIDTH);
    expect(cancel.x + cancel.width).toBeLessThan(crash.x);
    expect(cancel.y).toBe(crash.y);
    expect(cancel.width).toBeCloseTo(crash.width, 0);
    expect([cancel.height, crash.height]).toEqual([
      DIALOG_BUTTON_HEIGHT,
      DIALOG_BUTTON_HEIGHT,
    ]);
  });
});

test.describe("the crash question on a phone", () => {
  test.use({ backend: developmentBuild("android", freshCalls()) });
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) >= MEDIUM_MIN_WIDTH,
    "phone-width screens only",
  );

  test("is a sheet with Crash and quit stacked above Cancel", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const dialog = await openCrashQuestion(page);
    const sheet = await boxOf(dialog);

    const crash = await boxOf(
      dialog.getByRole("button", { name: "Crash and quit" }),
    );
    const cancel = await boxOf(dialog.getByRole("button", { name: "Cancel" }));

    expect(sheet.y + sheet.height).toBeCloseTo(viewportOf(page).height, 0);
    expect(crash.y + crash.height).toBeLessThan(cancel.y);
    for (const button of [crash, cancel]) {
      expect(button.x).toBe(sheet.x + SHEET_INSET);
      expect(button.width).toBe(sheet.width - 2 * SHEET_INSET);
      expect(button.height).toBe(SHEET_BUTTON_HEIGHT);
    }
  });
});

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`in a release build on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.use(onPlatform(platform));

    test("lists Advanced just above About", async ({ page }) => {
      await page.goto("/settings");
      await expect(
        sectionLinks(page).filter({ hasText: "About" }).first(),
      ).toBeVisible();

      const names = (await sectionLinks(page).allInnerTexts()).map((name) =>
        name.trim(),
      );
      const advanced = names.findIndex((name) => name.startsWith("Advanced"));

      expect(names[advanced + 1]).toMatch(/^About/);
    });

    test("gives Advanced no summary", async ({ page }) => {
      test.skip(
        !showsSummaries(page, platform),
        "settings opens its first section beside the list",
      );
      await page.goto("/settings");

      const advanced = advancedRow(page);

      await expect(advanced).toHaveText("Advanced");
    });

    test("opens Advanced without the development build note or the crash tests", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      await expect(
        page.getByRole("heading", { level: 1, name: "Advanced" }),
      ).toBeVisible();
      await expect(page.getByRole("note")).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Crash reports" }),
      ).toHaveCount(0);
    });
  });
}

test.describe("the Advanced page of a release build", () => {
  test.use(onPlatform("linux"));

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("/settings/advanced");
      await expect(
        page.getByRole("heading", { level: 1, name: "Advanced" }),
      ).toBeVisible();

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("Undo", () => {
  test.use({
    backend: {
      ...onPlatform("android").backend,
      libraryTags: () => [{ name: "Sea", seriesCount: 1 }],
      removeLibraryTag: () => [],
    },
  });

  test("remembers how Undo is offered", async ({ page }) => {
    await page.goto("/settings/advanced");

    await page.getByRole("switch", { name: "Offer Undo" }).click();
    const select = page.getByRole("combobox", { name: "Keep Undo for" });
    if (await select.isVisible()) {
      await select.click();
      await page.getByRole("option", { name: "30 seconds" }).click();
    } else {
      await page.getByRole("button", { name: /^Keep Undo for/ }).click();
      await page
        .getByRole("dialog", { name: "Keep Undo for" })
        .getByRole("radio", { name: "30 seconds" })
        .click();
    }
    await page
      .getByRole("switch", { name: "Hold it while hovered or focused" })
      .click();
    await page.reload();

    await expect(
      page.getByRole("switch", { name: "Offer Undo" }),
    ).not.toBeChecked();
    const reloaded = page.getByRole("combobox", { name: "Keep Undo for" });
    if (await reloaded.isVisible()) {
      await expect(reloaded).toHaveText("30 seconds");
    } else {
      await expect(
        page.getByRole("button", { name: /^Keep Undo for/ }),
      ).toContainText("30 seconds");
    }
    await expect(
      page.getByRole("switch", { name: "Hold it while hovered or focused" }),
    ).not.toBeChecked();
  });

  test("waits for a screen reader unless told not to, and remembers the choice", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const waits = page.getByRole("switch", {
      name: "Wait for screen readers",
    });
    await expect(waits).toBeChecked();

    await waits.click();
    await page.reload();

    await expect(
      page.getByRole("switch", { name: "Wait for screen readers" }),
    ).not.toBeChecked();
  });

  test("tells of a deletion without Undo once Undo is turned off", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    await page.getByRole("switch", { name: "Offer Undo" }).click();

    await page.goto("/settings/library/tags");
    await page.getByRole("button", { name: "Delete Sea" }).click();

    await expect(page.getByText("Sea deleted")).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });
});

test.describe("Undo on iOS", () => {
  test.use(onPlatform("ios"));

  test("names Undo's touch and VoiceOver switches in the iPhone's words", async ({
    page,
  }) => {
    test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "the iPhone's words");
    await page.goto("/settings/advanced");

    await expect(
      page.getByRole("switch", { name: "Pause while you touch it" }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Wait for VoiceOver" }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Hold it while hovered or focused" }),
    ).toHaveCount(0);
  });

  test("keeps the words of Undo's switches on an iPad", async ({ page }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "the iPad's words");
    await page.goto("/settings/advanced");

    await expect(
      page.getByRole("switch", { name: "Hold it while hovered or focused" }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Wait for screen readers" }),
    ).toBeVisible();
  });
});
