import type { Page } from "@playwright/test";

import type { IpcError, UpdateStatus } from "../../src/lib/ipc/bindings.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const SERIES = sampleSeries(6);
const VERSION = "0.2.0";
const TITLE = `Omnileaf ${VERSION} is available`;
const NOT_KEPT = "Couldn’t keep that choice. Try again.";
const NEWER_SHOWN: UpdateStatus = {
  isAutomatic: true,
  release: {
    kind: "newer",
    version: VERSION,
    headline: null,
    releasePage: `https://github.com/omnileaf/omnileaf/releases/tag/v${VERSION}`,
    notice: "shown",
  },
};
const reports = new ErrorReports();

function updatingBackend(
  status: UpdateStatus,
  overrides: Partial<FakeBackend>,
): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => ({ ...fakeAppInfo("android"), checksForUpdates: true }),
    librarySeries: pagedSeries(() => SERIES),
    librarySeriesCount: () => SERIES.length,
    updateStatus: () => status,
    checkForUpdatesIfDue: () => ({ outcome: null, status }),
    updateNotices: () => ({
      isOn: false,
      canShow: true,
      access: "allowed" as const,
    }),
    rememberUpdateNoticeWords: () => null,
    offerInterfaceErrorReport: reports.offer,
    ...overrides,
  };
}

testOnlyInItsWebview("android");

test.beforeEach(() => {
  reports.clear();
});

function banner(page: Page) {
  return page.getByRole("status").filter({ hasText: TITLE });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
  await expect(banner(page)).toBeVisible();
}

let releasePageFailure: IpcError = {
  code: "browserUnavailable",
  message: "the browser could not be opened",
};

test.describe("the update banner when the core refuses", () => {
  test.use({
    backend: updatingBackend(NEWER_SHOWN, {
      snoozeUpdate: refused,
      skipUpdate: refused,
      openReleasePage: () => {
        throw new CommandFailure(releasePageFailure);
      },
    }),
  });

  test("says Not now wasn't kept, in one notice and no error dialog, and keeps the banner", async ({
    page,
  }) => {
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "Not now" }).click();

    await expectOnlyTheFailureNotice(page, NOT_KEPT, reports);
    await expect(banner(page)).toBeVisible();
  });

  test("says Skip this version wasn't kept, in one notice and no error dialog", async ({
    page,
  }) => {
    await openLibrary(page);
    await banner(page)
      .getByRole("button", { name: "More for this notice" })
      .click();

    await page.getByRole("menuitem", { name: "Skip this version" }).click();

    await expectOnlyTheFailureNotice(page, NOT_KEPT, reports);
  });

  test("says the browser couldn't be opened when it is the browser that is missing", async ({
    page,
  }) => {
    releasePageFailure = {
      code: "browserUnavailable",
      message: "the browser could not be opened",
    };
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "View release" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "Couldn’t open your browser. Try again.",
    );
    await framesPassed(page);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    expect(reports.offered).toEqual([]);
  });

  test("says the release page couldn't be opened, not the browser, when it never got that far", async ({
    page,
  }) => {
    releasePageFailure = {
      code: "updateCheckUnavailable",
      message: "the update status could not be read",
    };
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "View release" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t open the release page. Try again.",
      reports,
    );
    await expect(page.getByText("Couldn’t open your browser")).toHaveCount(0);
  });

  test("still reports a failure that should not happen, with no notice", async ({
    page,
  }) => {
    releasePageFailure = {
      code: "internal",
      message: "the release has no page",
    };
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "View release" }).click();

    await expect.poll(() => reports.offered.length).toBe(1);
    await expect(
      page
        .getByRole("region", { name: /^Notifications/u })
        .getByRole("listitem")
        .filter({ hasText: "Couldn’t open" }),
    ).toHaveCount(0);
  });
});

test.describe("the update settings when the core refuses", () => {
  const unchecked: UpdateStatus = {
    isAutomatic: false,
    release: { kind: "unchecked" },
  };

  test.use({
    backend: updatingBackend(unchecked, {
      setAutomaticUpdateCheck: refused,
      turnUpdateNoticesOn: refused,
    }),
  });

  test("says the automatic check wasn't changed, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const automatic = page.getByRole("switch", {
      name: "Check for updates automatically",
    });
    await expect(automatic).not.toBeChecked();

    await automatic.click();

    await expectOnlyTheFailureNotice(page, NOT_KEPT, reports);
    await expect(automatic).not.toBeChecked();
  });
});

test.describe("the update notifications when the core refuses", () => {
  test.use({
    backend: updatingBackend(
      { isAutomatic: true, release: { kind: "unchecked" } },
      { turnUpdateNoticesOn: refused },
    ),
  });

  test("says the notifications weren't changed, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const notify = page
      .getByRole("main")
      .getByRole("switch", { name: "Notify me about updates" });
    await expect(notify).not.toBeChecked();

    await notify.click();

    await expectOnlyTheFailureNotice(page, NOT_KEPT, reports);
    await expect(notify).not.toBeChecked();
  });
});
