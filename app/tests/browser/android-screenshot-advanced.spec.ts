import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

test.describe("Screenshot mode on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("holds the main switch in a filled soft-accent tile with 28px corners", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/screenshot-mode");
    const main = page.getByRole("switch", { name: "Screenshot mode" }).first();

    await expect(main).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-accent-soft"),
    );
    await expect(main).toHaveCSS("border-top-left-radius", "28px");
  });

  test("insets the main switch tile 16px and names it in 22px type in the soft accent's text colour", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/screenshot-mode");
    const main = page.getByRole("switch", { name: "Screenshot mode" }).first();
    const title = main.getByText("Screenshot mode", { exact: true });
    const box = await boxOf(main);
    const titleBox = await boxOf(title);

    const intro = await boxOf(
      page.getByText(/^Swaps names and covers for stand-ins/),
    );

    expect(box.y - (intro.y + intro.height)).toBeCloseTo(8, 0);
    expect(box.x).toBeCloseTo(16, 0);
    expect(box.width).toBeCloseTo(358, 0);
    expect(box.height).toBeCloseTo(72, 0);
    expect(titleBox.x - box.x).toBeCloseTo(24, 0);
    await expect(title).toHaveCSS("font-size", "22px");
    await expect(title).toHaveCSS("line-height", "28px");
    await expect(title).toHaveCSS("letter-spacing", "normal");
    await expect(title).toHaveCSS(
      "color",
      await tokenColour(page, "--color-on-accent-soft"),
    );
  });

  test("starts Turn it on quickly and its long-press row 16px in, the row's 24px icon before words 56px in", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/screenshot-mode");
    const heading = page.getByRole("heading", {
      name: "Turn it on quickly",
    });
    const name = await boxOf(page.getByText("Long-press the Omnileaf icon"));
    const icon = await boxOf(page.locator("main [data-icon=smartphone]"));
    const headingBox = await boxOf(heading);
    const headingStart = await heading.evaluate((element) =>
      parseFloat(getComputedStyle(element).paddingInlineStart),
    );

    expect(headingBox.x + headingStart).toBeCloseTo(16, 0);
    expect(icon).toMatchObject({ x: 16, width: 24, height: 24 });
    expect(name.x).toBeCloseTo(56, 0);
  });

  test("sets Turn off after as a row with its value under its name that opens a choice dialog", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/screenshot-mode");
    const row = page.getByRole("button", { name: /^Turn off after/ });

    await expect(row).toContainText("1 hour");
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Turn off after" });
    await dialog.getByRole("radio", { name: "Never" }).click();

    await expect(dialog).toBeHidden();
    await expect(row).toContainText("Never");
  });

  test("heads Turn it on quickly in the accent and shows the long-press row with a bare icon, its name tracked as a row title", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/screenshot-mode");
    const heading = page.getByRole("heading", {
      name: "Turn it on quickly",
    });
    const name = page.getByText("Long-press the Omnileaf icon");

    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
    await expect(name).toHaveCSS("font-size", "16px");
    await expect(name).toHaveCSS("font-weight", "400");
    await expect(name).toHaveCSS("letter-spacing", "0.5px");
  });
});

test.describe("Advanced on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's list rows");
  });

  test("heads Undo in the accent and runs its rows edge to edge, flat", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const heading = page.getByRole("heading", { name: "Undo", exact: true });
    const row = page.getByRole("switch", { name: /^Offer Undo/ });

    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-button-plain"),
    );
    expect((await boxOf(row)).x).toBeLessThanOrEqual(1);
    await expect(row).toHaveCSS("border-top-width", "0px");
  });

  test("sets Keep Undo for as a row with its value under its name", async ({
    page,
  }) => {
    await page.goto("/settings/advanced");
    const row = page.getByRole("button", { name: /^Keep Undo for/ });

    await expect(row).toContainText(/\d+ seconds/);
    await expect(row).toHaveAttribute("aria-haspopup", "dialog");
  });
});
