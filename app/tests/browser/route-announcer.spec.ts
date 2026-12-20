import { boxOf, expect, test } from "./fixtures.ts";

/** The app's webview allows the shell's style elements by hash and no style attribute, yet the announcer's cloned style still applies and only its refusal is logged. */
const APP_STYLE_ATTRIBUTE_POLICY = "style-src-attr 'none'";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "content-security-policy": APP_STYLE_ATTRIBUTE_POLICY,
      },
    });
  });
});

test("keeps the route announcer a 1 px live region holding the new page's title under the app's policy @native", async ({
  page,
}) => {
  await page.goto("/");

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "History" })
    .click();
  await expect(page).toHaveURL("/history");

  const announcer = page.locator("#svelte-announcer");
  await expect(announcer).toHaveText(await page.title());
  await expect(announcer).toHaveAttribute("aria-live", "assertive");
  await expect(announcer).not.toHaveCSS("display", "none");
  const box = await boxOf(announcer);
  expect({ width: box.width, height: box.height }).toEqual({
    width: 1,
    height: 1,
  });
});
