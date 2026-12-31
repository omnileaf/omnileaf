import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  FAKE_APP_VERSION,
  test,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

test.describe("About on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("sets each row's name at 16px in regular weight, with no line and no chevron", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const row = page
      .getByRole("main")
      .getByRole("link", { name: /^Open-source licences/ });
    const name = row.getByText("Open-source licences", { exact: true });

    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(row).toHaveText("Open-source licences");
    await expect(row.locator("[data-icon=file-text]")).toBeVisible();
    await expect(row.locator("svg:visible, [data-icon]:visible")).toHaveCount(
      1,
    );
    await expect(name).toHaveCSS("letter-spacing", "0.5px");
  });

  test("sets the rows flush with bare 24px icons at x=16 and names at x=56, with no line between them", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const list = page.getByRole("main").getByRole("list").first();
    const row = list.getByRole("link", { name: /^Report a problem/ });
    const icon = row.locator("[data-icon=bug]");

    expect((await boxOf(icon)).x).toBe(16);
    expect((await boxOf(icon)).width).toBe(24);
    expect(
      (await boxOf(row.getByText("Report a problem", { exact: true }))).x,
    ).toBe(56);
    await expect(list).toHaveCSS("border-top-width", "0px");
    await expect(row).toHaveCSS("border-bottom-width", "0px");
    expect((await boxOf(row)).x).toBe(0);
  });

  test("dates the version under the name, and the version details the same way", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const line = page
      .getByRole("main")
      .getByText(new RegExp(`^Version ${FAKE_APP_VERSION} · `));
    await expect(line).toBeVisible();

    const built = (await line.textContent())?.split(" · ")[1] ?? "";

    expect(built).toMatch(/\d{4}/);
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Version details" })
        .getByText(`${FAKE_APP_VERSION} · ${built}`, { exact: true }),
    ).toBeVisible();
  });

  test("names the app in 24px regular type over a round icon", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const name = page.getByRole("heading", { name: "Omnileaf", level: 2 });
    const icon = page.locator("[data-slot=app-mark]");

    await expect(name).toHaveCSS("font-weight", "400");
    await expect(name).toHaveCSS("font-size", "24px");
    await expect(name).toHaveCSS("line-height", "32px");
    expect((await boxOf(icon)).width).toBe(72);
    expect(
      parseFloat(
        await icon.evaluate((node) => getComputedStyle(node).borderRadius),
      ),
    ).toBeGreaterThanOrEqual(36);
  });

  test("draws each row's leading icon in the muted colour and Copy as a 40px button 24px in from the end", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const row = page.getByRole("link", { name: /Report a problem/ });
    const hint = row.getByText(/^Nothing is sent until you choose where/);
    const copy = page.getByRole("button", { name: "Copy version details" });
    const copyBox = await boxOf(copy);
    const main = await boxOf(page.getByRole("main"));

    await expect(row.locator("[data-icon]").first()).toHaveCSS(
      "color",
      await hint.evaluate((element) => getComputedStyle(element).color),
    );
    expect(copyBox).toMatchObject({ width: 40, height: 40 });
    expect(main.x + main.width - (copyBox.x + copyBox.width)).toBeCloseTo(
      24,
      0,
    );
  });

  test("pads the head block 24px, the name 16px under the icon and a 14/20 version line 8px under it", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const title = await boxOf(page.getByRole("heading", { level: 1 }));
    const icon = await boxOf(page.locator("[data-slot=app-mark]"));
    const name = await boxOf(
      page.getByRole("heading", { name: "Omnileaf", level: 2 }),
    );
    const version = page.getByText(/^Version \d/);
    const versionBox = await boxOf(version);
    const firstRow = await boxOf(
      page.getByRole("link", { name: /Report a problem/ }),
    );

    expect(icon.y - (title.y + title.height)).toBeCloseTo(24, 0);
    expect(name.y - (icon.y + icon.height)).toBeCloseTo(16, 0);
    expect(versionBox.y - (name.y + name.height)).toBeCloseTo(8, 0);
    await expect(version).toHaveCSS("font-size", "14px");
    await expect(version).toHaveCSS("line-height", "20px");
    expect(firstRow.y - (versionBox.y + versionBox.height)).toBeCloseTo(24, 0);
  });

  test("sets the licence note in 14/20 type with its words 16px from each edge", async ({
    page,
  }) => {
    await page.goto("/settings/about");
    const note = page.getByText(/^Omnileaf is free software/);

    const type = await note.evaluate((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return [
        style.fontSize,
        style.lineHeight,
        style.letterSpacing,
        box.left + Number.parseFloat(style.paddingInlineStart),
        window.innerWidth -
          (box.right - Number.parseFloat(style.paddingInlineEnd)),
      ];
    });

    expect(type).toEqual(["14px", "20px", "0.25px", 16, 16]);
  });
});

const CHECKED_SCREENS = [
  "/settings/about",
  "/settings/about/licences",
] as const;

test.describe(
  "About checked for accessibility on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    for (const colorScheme of ["light", "dark"] as const) {
      for (const route of CHECKED_SCREENS) {
        test(`has no accessibility violations on ${route} in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await page.goto(route);
          await expect(page.getByRole("main")).toBeVisible();

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    }
  },
);
