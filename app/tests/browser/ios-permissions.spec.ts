import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";

test.use({
  backend: { ...DEFAULT_BACKEND, appInfo: () => fakeAppInfo("ios") },
});

test("lists only the permissions of features iOS has, at every width", async ({
  page,
}) => {
  await page.goto("/settings/privacy/permissions");
  const rows = page
    .getByRole("list", { name: "Permissions" })
    .getByRole("listitem");
  await expect(rows.first()).toBeVisible();

  await expect(rows.filter({ hasText: "Folders" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Notifications" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Local network" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Camera" })).toHaveCount(0);
});

test.describe("the Permissions page on an iPhone", () => {
  test.beforeEach(({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "iPads keep the outlined list",
    );
  });

  test("sets the permissions on a white plate over the grey ground, and iOS's Settings on its own", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/permissions");
    const list = page.getByRole("list", { name: "Permissions" });
    const open = page.getByRole("button", { name: "Open iOS Settings" });
    await expect(open).toBeVisible();

    await expect(page.locator("[data-ground=grouped]")).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect(list).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
    await expect(list.getByRole("button")).toHaveCount(0);
    const plate = await boxOf(list);
    const settings = await boxOf(open);
    expect(settings.y).toBeGreaterThan(plate.y + plate.height);
    expect(settings.x).toBe(plate.x);
    expect(settings.width).toBe(plate.width);
  });

  test("draws bare accent glyphs and says each state in plain grey at the row's end", async ({
    page,
  }) => {
    await page.goto("/settings/privacy/permissions");
    const list = page.getByRole("list", { name: "Permissions" });
    const state = list.getByText("Not asked yet").last();
    await expect(state).toBeVisible();

    await expect(list.locator("[data-icon=bell]")).toHaveCSS(
      "color",
      await tokenColour(page, "--color-accent"),
    );
    await expect(list.locator("[data-slot=badge]")).toHaveCount(0);
    await expect(state).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
    await expect(state).toHaveCSS("border-top-width", "0px");
  });

  test("keeps every word on a narrow iPhone at the largest text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/settings/privacy/permissions");
    await expect(page.getByText("Not asked yet").last()).toBeVisible();

    expect(await sidewaysOverflow(page)).toEqual([]);
  });
});
