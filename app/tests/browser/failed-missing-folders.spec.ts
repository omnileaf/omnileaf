import type { Locator, Page } from "@playwright/test";

import type {
  FolderProblem,
  MissingFolder,
} from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  expectTheNoticeToLapse,
  expectTheNoticeToStay,
  notices,
  refused,
} from "./failed-actions.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";
const NAS_MANGA = { server: "nas", name: "nas/manga" };
const reports = new ErrorReports();

let missing: MissingFolder[] = [];

function folderWith(problem: FolderProblem, name: string): MissingFolder {
  return {
    folder: {
      id: FOLDER_ID,
      kind: "linked",
      name,
      location: `/media/${name}`,
      isAvailable: false,
    },
    problem,
    hiddenSeries: 41,
    isShownAnyway: false,
  } as MissingFolder;
}

function backendMissing(overrides: Partial<FakeBackend>): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    missingLibraryFolders: () => missing,
    libraryHiddenSeriesCount: () =>
      missing.some((one) => !one.isShownAnyway) ? 41 : 0,
    libraryFolderBookCount: () => 41,
    offerInterfaceErrorReport: reports.offer,
    ...overrides,
  };
}

function notice(page: Page, title: string | RegExp): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) })
    .or(
      page
        .getByRole("status")
        .filter({ has: page.getByText(title, { exact: true }) }),
    );
}

test.beforeEach(() => {
  reports.clear();
});

test.describe("a folder that isn't there", () => {
  test.beforeEach(() => {
    missing = [folderWith({ kind: "missing" }, "Comics")];
  });

  test.describe("when finding it fails", () => {
    test.use({ backend: backendMissing({ relocateLibraryFolder: refused }) });

    test("says the folder couldn't be used, in one notice and no error dialog", async ({
      page,
    }) => {
      await page.goto("/");
      const gone = notice(page, "Comics isn’t there");
      await settle(gone);

      await gone.getByRole("button", { name: "Find the folder" }).click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t use that folder. Try again.",
        reports,
        1,
      );
    });
  });

  for (const [code, words] of [
    ["folderChooserMissing", "Couldn’t open a folder chooser"],
    ["folderUnreadable", "Couldn’t read that folder"],
  ] as const) {
    test.describe(`when finding it fails with ${code}`, () => {
      test.use({
        backend: backendMissing({
          relocateLibraryFolder: () => {
            throw new CommandFailure({ code, message: "the folder failed" });
          },
        }),
      });

      test(`says ${words}, in one notice and no error dialog`, async ({
        page,
      }) => {
        await page.goto("/");
        const gone = notice(page, "Comics isn’t there");
        await settle(gone);

        await gone.getByRole("button", { name: "Find the folder" }).click();

        await expectOnlyTheFailureNotice(page, words, reports, 1);
      });
    });
  }

  test.describe("when showing its series anyway fails", () => {
    test.use({
      backend: backendMissing({ showMissingLibraryFolder: refused }),
    });

    test("says the series couldn't be shown, in one notice and no error dialog", async ({
      page,
    }) => {
      await page.goto("/");
      const gone = notice(page, "Comics isn’t there");
      await settle(gone);

      await gone.getByRole("button", { name: "Show them anyway" }).click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t show Comics. Try again.",
        reports,
        1,
      );
    });
  });
});

test.describe("a network share that wants a sign-in, when the sign-in can't be tried", () => {
  test.use({ backend: backendMissing({ signInToLibraryFolder: refused }) });

  test.beforeEach(() => {
    missing = [folderWith({ kind: "needsSignIn", share: NAS_MANGA }, "Manga")];
  });

  test("says it couldn't sign in, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/");
    const share = notice(page, "Sign in to see Manga");
    await settle(share);

    await share.getByRole("button", { name: "Sign in" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t sign in to Manga",
      reports,
    );
  });
});

test.describe("a network share the system mounts, when reading it again fails", () => {
  test.use({ backend: backendMissing({ rescanLibraryFolder: refused }) });

  test.beforeEach(() => {
    missing = [
      folderWith({ kind: "needsMounting", share: NAS_MANGA }, "Manga"),
    ];
  });

  test("says it couldn't rescan, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/");
    const share = notice(page, "Mount Manga’s share again");
    await settle(share);

    await share.getByRole("button", { name: "Try again" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t rescan Manga. Try again.",
      reports,
      1,
    );
  });
});

test.describe("an Android folder Omnileaf lost access to, when unlinking it fails", () => {
  test.use({ backend: backendMissing({ removeLibraryFolder: refused }) });

  test.beforeEach(() => {
    missing = [folderWith({ kind: "lostAccess" }, "Manga")];
  });

  test("says it couldn't remove the folder, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/");
    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Unlink it" })
      .click();
    const question = page.getByRole("alertdialog");
    await settle(question);

    await question.getByRole("button", { name: "Remove folder" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t remove Manga. Try again.",
      reports,
      1,
    );
  });
});

test.describe("a series' folder, when showing it fails", () => {
  test.use({ backend: backendMissing({ showSeriesInFolder: refused }) });

  test.skip(({ hasTouch }) => hasTouch, "a pointer right-clicks");

  test.beforeEach(() => {
    missing = [];
  });

  test("says the folder couldn't be opened, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto("/");
    const link = page
      .getByRole("list", { name: "Series" })
      .getByRole("link")
      .first();
    await expect(link).toBeVisible();
    await link.click({ button: "right" });

    await page.getByRole("menuitem", { name: "Show in folder" }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t open the folder. Try again.",
      reports,
    );
  });
});

interface CardFailure {
  readonly name: string;
  readonly problem: FolderProblem;
  readonly folder: string;
  readonly card: string;
  readonly overrides: Partial<FakeBackend>;
  readonly press: readonly string[];
  readonly warning: string;
}

const CHOOSER_MISSING = new CommandFailure({
  code: "folderChooserMissing",
  message: "the folder failed",
});

const LAPSING_CARD_FAILURES: readonly CardFailure[] = [
  {
    name: "finding a folder that isn't there",
    problem: { kind: "missing" },
    folder: "Comics",
    card: "Comics isn’t there",
    overrides: { relocateLibraryFolder: refused },
    press: ["Find the folder"],
    warning: "Couldn’t use that folder. Try again.",
  },
  {
    name: "showing its series anyway",
    problem: { kind: "missing" },
    folder: "Comics",
    card: "Comics isn’t there",
    overrides: { showMissingLibraryFolder: refused },
    press: ["Show them anyway"],
    warning: "Couldn’t show Comics. Try again.",
  },
  {
    name: "reading a share the system mounts again",
    problem: { kind: "needsMounting", share: NAS_MANGA },
    folder: "Manga",
    card: "Mount Manga’s share again",
    overrides: { rescanLibraryFolder: refused },
    press: ["Try again"],
    warning: "Couldn’t rescan Manga. Try again.",
  },
  {
    name: "unlinking a folder Omnileaf lost access to",
    problem: { kind: "lostAccess" },
    folder: "Manga",
    card: "Omnileaf can’t open Manga",
    overrides: { removeLibraryFolder: refused },
    press: ["Unlink it", "Remove folder"],
    warning: "Couldn’t remove Manga. Try again.",
  },
];

test.describe(
  "a folder's card on an Android phone, when acting on it fails",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android shows one notice at a time");
      await page.clock.install();
    });

    for (const failure of LAPSING_CARD_FAILURES) {
      test.describe(failure.name, () => {
        test.use({ backend: backendMissing(failure.overrides) });

        test.beforeEach(() => {
          missing = [folderWith(failure.problem, failure.folder)];
        });

        test("lets the warning go by itself, as the card stays to try again", async ({
          page,
        }) => {
          await page.goto("/");
          const card = notice(page, failure.card);
          await settle(card);

          for (const button of failure.press) {
            await page.getByRole("button", { name: button }).click();
          }

          await expectTheNoticeToLapse(page, failure.warning);
          await expect(card).toBeVisible();
        });

        test("lets the warning go by itself though the press left the mouse where it rose", async ({
          page,
        }) => {
          await page.goto("/");
          await settle(notice(page, failure.card));
          for (const button of failure.press) {
            await page.getByRole("button", { name: button }).click();
          }
          const box = await boxOf(
            notices(page).filter({ hasText: failure.warning }),
          );

          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

          await expectTheNoticeToLapse(page, failure.warning);
        });
      });
    }

    test.describe("finding a folder with no folder chooser on the phone", () => {
      test.use({
        backend: backendMissing({
          relocateLibraryFolder: () => {
            throw CHOOSER_MISSING;
          },
        }),
      });

      test.beforeEach(() => {
        missing = [folderWith({ kind: "missing" }, "Comics")];
      });

      test("keeps the warning, as trying again can't help", async ({
        page,
      }) => {
        await page.goto("/");
        const card = notice(page, "Comics isn’t there");
        await settle(card);

        await card.getByRole("button", { name: "Find the folder" }).click();

        await expectTheNoticeToStay(page, "Couldn’t open a folder chooser");
      });
    });
  },
);

test.describe(
  "a problem needing attention on an Android phone, when fixing it fails",
  { tag: "@native" },
  () => {
    test.use({ backend: backendMissing({ signInToLibraryFolder: refused }) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Needs attention sheet");
      missing = [
        folderWith({ kind: "needsSignIn", share: NAS_MANGA }, "Manga"),
      ];
    });

    test("says it couldn't sign in, in one notice that goes by itself and no error dialog", async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto("/");
      await page.getByRole("button", { name: /need.*attention/i }).click();
      const sheet = page.getByRole("dialog", { name: /Needs attention/i });
      await settle(sheet);

      await sheet.getByRole("button", { name: "Sign in" }).tap();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t sign in to Manga",
        reports,
      );
      await expectTheNoticeToLapse(page, "Couldn’t sign in to Manga");
    });
  },
);

test.describe("signing in from Needs attention", { tag: "@native" }, () => {
  for (const outcome of ["failed", "signedIn", "cancelled"] as const) {
    test.describe(outcome, () => {
      let signedInto: string | undefined;
      test.use({
        backend: backendMissing({
          signInToLibraryFolder: (id) => {
            signedInto = id;
            return outcome;
          },
        }),
      });

      test(`handles a ${outcome} sign-in`, async ({ page, platform }) => {
        test.skip(platform !== "android", "Android's Needs attention sheet");
        signedInto = undefined;
        missing = [
          folderWith({ kind: "needsSignIn", share: NAS_MANGA }, "Manga"),
        ];
        await page.goto("/");
        await page.getByRole("button", { name: /need.*attention/i }).click();
        const sheet = page.getByRole("dialog", { name: /Needs attention/i });

        await sheet.getByRole("button", { name: "Sign in" }).click();

        await expect.poll(() => signedInto).toBe(FOLDER_ID);
        if (outcome === "failed") {
          await expectOnlyTheFailureNotice(
            page,
            "Couldn’t sign in to Manga",
            reports,
          );
        } else {
          await framesPassed(page);
          await expect(notices(page)).toHaveCount(0);
          expect(reports.offered).toEqual([]);
        }
      });
    });
  }
});

test.describe(
  "when Screenshot mode turns on during a folder repair",
  { tag: "@native" },
  () => {
    let attempted: string | undefined;
    let letGo: () => void;
    let pending: Promise<void>;

    const backend = backendMissing({
      signInToLibraryFolder: async (id) => {
        attempted = id;
        await pending;
        return refused();
      },
      rescanLibraryFolder: async (id) => {
        attempted = id;
        await pending;
        return refused();
      },
    });
    test.use({ backend });

    test.beforeEach(() => {
      attempted = undefined;
      pending = new Promise((resolve) => {
        letGo = resolve;
      });
    });

    test("masks a failed Needs attention rescan when it arrives", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's Needs attention sheet");
      missing = [
        folderWith({ kind: "needsMounting", share: NAS_MANGA }, "Manga"),
      ];
      await page.goto("/");
      await page.getByRole("button", { name: /need.*attention/i }).click();
      const sheet = page.getByRole("dialog", { name: /Needs attention/i });

      await sheet.getByRole("button", { name: "Try again" }).click();
      await expect.poll(() => attempted).toBe(FOLDER_ID);
      await page.keyboard.press("Control+Shift+H");
      const mode = notices(page).filter({ hasText: "Screenshot mode is on" });
      await mode.getByRole("button", { name: "Dismiss" }).click();
      letGo();

      await expect(
        notices(page).filter({ hasText: /Couldn’t rescan Folder \d+/u }),
      ).toHaveCount(1);
      await expect(
        notices(page).filter({ hasText: "Couldn’t rescan Manga" }),
      ).toHaveCount(0);
      expect(reports.offered).toEqual([]);
    });

    test("masks a failed Library sign-in in the card or toast", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "ios", "uses the Control shortcut");
      missing = [
        folderWith({ kind: "needsSignIn", share: NAS_MANGA }, "Manga"),
      ];
      await page.goto("/");
      const signIn = notice(page, "Sign in to see Manga");

      await signIn.getByRole("button", { name: "Sign in" }).click();
      await expect.poll(() => attempted).toBe(FOLDER_ID);
      await page.keyboard.press("Control+Shift+H");
      const mode = notices(page).filter({ hasText: "Screenshot mode is on" });
      await mode.getByRole("button", { name: "Dismiss" }).click();
      letGo();

      const failed = notice(page, /^Couldn’t sign in to Folder \d+$/u);
      await expect(failed).toBeVisible();
      await expect(failed).not.toContainText("Manga");
      await expect(failed).not.toContainText(NAS_MANGA.name);
      await expect(
        failed.getByRole("button", { name: "Sign in again" }),
      ).toBeVisible();
      expect(reports.offered).toEqual([]);
    });
  },
);

test.describe(
  "a folder that isn't there on an Android phone, when hiding its series again fails",
  { tag: "@native" },
  () => {
    let isShown = false;

    test.use({
      backend: backendMissing({
        showMissingLibraryFolder: (_id, shown) => {
          if (shown) {
            isShown = true;
            missing = missing.map((one) => ({ ...one, isShownAnyway: true }));
            return null;
          }
          return refused();
        },
      }),
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's inline card");
      isShown = false;
      missing = [folderWith({ kind: "missing" }, "Comics")];
    });

    test("says the series couldn't be hidden, in one notice that goes by itself and no error dialog", async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto("/");
      const card = notice(page, "Comics isn’t there");
      await settle(card);
      await card.getByRole("button", { name: "Show them anyway" }).click();
      await expect.poll(() => isShown).toBe(true);

      await card.getByRole("button", { name: "Hide them again" }).click();

      await expectOnlyTheFailureNotice(
        page,
        "Couldn’t hide Comics. Try again.",
        reports,
      );
      await expectTheNoticeToLapse(page, "Couldn’t hide Comics. Try again.");
    });
  },
);

test.describe("in Screenshot mode", () => {
  const SCREENSHOT_MODE_ON = JSON.stringify({ activity: { kind: "on" } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript((stored) => {
      window.localStorage.setItem("omnileaf.screenshotMode", stored);
    }, SCREENSHOT_MODE_ON);
  });

  async function expectNoRealName(
    page: Page,
    failure: RegExp,
    name: string,
  ): Promise<void> {
    const failed = page.getByRole("listitem").filter({ hasText: failure });
    await expect(failed).toHaveCount(1);
    await expect(failed).not.toContainText(name);
    expect(reports.offered).toEqual([]);
  }

  test.describe("when showing a folder's series anyway fails", () => {
    test.use({
      backend: backendMissing({ showMissingLibraryFolder: refused }),
    });

    test("says the series couldn't be shown without the folder's name", async ({
      page,
    }) => {
      missing = [folderWith({ kind: "missing" }, "Comics")];
      await page.goto("/");

      await page.getByRole("button", { name: "Show them anyway" }).click();

      await expectNoRealName(page, /Couldn’t show Folder \d+/u, "Comics");
    });
  });

  test.describe("when reading a share again fails", () => {
    test.use({ backend: backendMissing({ rescanLibraryFolder: refused }) });

    test("says the rescan failed without the folder's name", async ({
      page,
    }) => {
      missing = [
        folderWith({ kind: "needsMounting", share: NAS_MANGA }, "Manga"),
      ];
      await page.goto("/");

      await page.getByRole("button", { name: "Try again" }).click();

      await expectNoRealName(page, /Couldn’t rescan Folder \d+/u, "Manga");
    });
  });

  test.describe("when unlinking a folder fails", () => {
    test.use({ backend: backendMissing({ removeLibraryFolder: refused }) });

    test("says the folder couldn't be removed without its name", async ({
      page,
    }) => {
      missing = [folderWith({ kind: "lostAccess" }, "Manga")];
      await page.goto("/");
      await page.getByRole("button", { name: "Unlink it" }).click();
      const question = page.getByRole("alertdialog");
      await settle(question);

      await question.getByRole("button", { name: "Remove folder" }).click();

      await expectNoRealName(page, /Couldn’t remove Folder \d+/u, "Manga");
    });
  });

  test.describe(
    "when fixing a problem needing attention on an Android phone fails",
    { tag: "@native" },
    () => {
      test.use({
        backend: backendMissing({
          signInToLibraryFolder: refused,
          rescanLibraryFolder: refused,
        }),
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's Needs attention sheet");
      });

      for (const [problem, button, failure] of [
        [
          { kind: "needsSignIn", share: NAS_MANGA },
          "Sign in",
          /Couldn’t sign in to Folder \d+/u,
        ],
        [
          { kind: "needsMounting", share: NAS_MANGA },
          "Try again",
          /Couldn’t rescan Folder \d+/u,
        ],
      ] as const) {
        test(`says ${button} failed without the folder's name`, async ({
          page,
        }) => {
          missing = [folderWith(problem, "Manga")];
          await page.goto("/");
          await page.getByRole("button", { name: /need.*attention/i }).click();
          const sheet = page.getByRole("dialog", { name: /Needs attention/i });
          await settle(sheet);

          await sheet.getByRole("button", { name: button }).click();

          await expectNoRealName(page, failure, "Manga");
        });
      }
    },
  );
});
