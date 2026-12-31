import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  test,
} from "./fixtures.ts";

const SYSTEM_OFFERS = "Also in Android settings › Apps › Omnileaf › Language.";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    systemAppLanguage: () => ({ offered: true, tag: null }),
  },
});

test.describe("Language on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("lists the languages as radio rows, the system one first with its language under it", async ({
    page,
  }) => {
    await page.goto("/settings/general/language");
    const system = page.getByRole("radio", { name: /Use the system language/ });
    const mark = system.locator("[data-radio-mark]");

    await expect(system).toBeChecked();
    await expect(mark).toHaveCSS("border-top-width", "2px");
    expect((await boxOf(mark)).width).toBeCloseTo(20, 0);
    await expect(system.getByText("Use the system language")).toHaveCSS(
      "font-weight",
      "400",
    );
    await expect(
      system.locator("svg:visible, [data-icon]:visible"),
    ).toHaveCount(0);
  });

  test("runs the languages right under the intro, the system row's language in 14/20 type", async ({
    page,
  }) => {
    await page.goto("/settings/general/language");
    const intro = await boxOf(page.getByText(/^Changes straight away/));
    const group = await boxOf(
      page.getByRole("radiogroup", { name: "Language" }),
    );
    const systemName = page
      .getByRole("radio", { name: /Use the system language/ })
      .locator("[lang]");

    expect(group.y - (intro.y + intro.height)).toBeCloseTo(0, 0);
    await expect(systemName).toHaveCSS("font-size", "14px");
    await expect(systemName).toHaveCSS("line-height", "20px");
  });

  test("sets every radio row's label in the row title's type, 16px with 0.5px tracking", async ({
    page,
  }) => {
    await page.goto("/settings/general/language");
    const labels = [
      page
        .getByRole("radio", { name: /Use the system language/ })
        .getByText("Use the system language", { exact: true }),
      page
        .getByRole("radio", { name: "English", exact: true })
        .getByText("English", { exact: true }),
    ];

    for (const label of labels) {
      await expect(label).toHaveCSS("font-size", "16px");
      await expect(label).toHaveCSS("letter-spacing", "0.5px");
    }
  });

  test("sets each language as a 56px row", async ({ page }) => {
    await page.goto("/settings/general/language");
    const english = page.getByRole("radio", { name: "English", exact: true });

    expect((await boxOf(english)).height).toBeCloseTo(56, 0);
  });

  test.describe("in the Android app", () => {
    test.use({
      backend: { ...DEFAULT_BACKEND, appInfo: () => fakeAppInfo("android") },
    });

    test("adds no footnote about languages to come", async ({ page }) => {
      await page.goto("/settings/general/language");
      await expect(
        page.getByRole("radio", { name: /Use the system language/ }),
      ).toBeVisible();

      await expect(page.getByText(/^More languages arrive/)).toHaveCount(0);
    });
  });

  test("says the system also offers the language on Android 13 and later", async ({
    page,
  }) => {
    await page.goto("/settings/general/language");

    await expect(page.getByText(SYSTEM_OFFERS)).toBeVisible();
  });
});

test.describe(
  "Language on an Android phone before Android 13",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        systemAppLanguage: () => ({ offered: false, tag: null }),
      },
    });

    test("leaves the system's language list out of the page", async ({
      page,
    }) => {
      await page.goto("/settings/general/language");

      await expect(page.getByText(/^Changes straight away/)).toBeVisible();
      await expect(page.getByText(SYSTEM_OFFERS)).toHaveCount(0);
    });
  },
);
