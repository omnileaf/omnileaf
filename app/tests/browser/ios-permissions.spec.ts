import { DEFAULT_BACKEND, expect, fakeAppInfo, test } from "./fixtures.ts";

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
