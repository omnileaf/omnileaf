import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  MISSING_COMICS,
  test,
  tokenColour,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);

type WireMissingFolders = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>;

let missing: WireMissingFolders = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    missingLibraryFolders: () => missing,
    relocateLibraryFolder: () => {
      missing = [];
      return null;
    },
    libraryHiddenSeriesCount: () => MISSING_COMICS.hiddenSeries,
  },
});

test.describe("Needs attention on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's top app bar");
    missing = [MISSING_COMICS];
  });

  test("sits in the top app bar as a warning button with a red count, before Search", async ({
    page,
  }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: /need.*attention/i });
    const search = page.getByRole("link", { name: /^Search/ });
    const badge = button.locator("[data-slot=badge]");

    await expect(badge).toHaveText("1");
    expect((await boxOf(button)).x).toBeLessThan((await boxOf(search)).x);
    await expect(badge).toHaveCSS(
      "background-color",
      await tokenColour(page, "--color-danger-fill"),
    );
    await expect(badge).toHaveCSS(
      "color",
      await tokenColour(page, "--color-on-danger"),
    );
  });

  test("opens the list of what needs attention in a sheet", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /need.*attention/i }).click();

    await expect(
      page.getByRole("dialog", { name: /Needs attention/i }),
    ).toBeVisible();
  });

  test("sets the sheet's problems as flat two-line rows with a tonal fix button and no badge on the title", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /need.*attention/i }).click();
    const sheet = page.getByRole("dialog", { name: /Needs attention/i });
    const title = sheet.getByText("Comics isn’t there");
    const fix = sheet.getByRole("button", { name: "Find it" });

    await expect(title).toHaveCSS("font-weight", "400");
    await expect(title).toHaveCSS("font-size", "16px");
    await expect(sheet.getByRole("list")).toHaveCSS("border-top-width", "0px");
    await expect(fix).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-accent-soft"),
    );
    await expect(sheet.locator("span.bg-chip")).toBeHidden();
  });

  test("says what became of the folder by now in its open sheet once the library changes", async ({
    page,
  }) => {
    missing = [{ ...MISSING_COMICS, problem: { kind: "driveDisconnected" } }];
    await page.goto("/");
    await page.getByRole("button", { name: /need.*attention/i }).click();
    const sheet = page.getByRole("dialog", { name: /Needs attention/i });
    await expect(sheet).toContainText("Comics isn’t connected");

    missing = [{ ...MISSING_COMICS, problem: { kind: "lostAccess" } }];
    await emitFakeEvent(page, "library-changed");

    await expect(sheet).toContainText("Omnileaf can’t open Comics");
    await expect(
      sheet.getByRole("button", { name: "Choose it again" }),
    ).toBeVisible();
  });

  test("takes the folder's card off the library too once it was found from the sheet", async ({
    page,
  }) => {
    await page.goto("/");
    const card = page.getByRole("status").filter({ hasText: "Comics" });
    await expect(card).toBeVisible();

    await page.getByRole("button", { name: /need.*attention/i }).click();
    await page
      .getByRole("dialog", { name: /Needs attention/i })
      .getByRole("button", { name: "Find it" })
      .click();

    await expect(card).toHaveCount(0);
  });
});
