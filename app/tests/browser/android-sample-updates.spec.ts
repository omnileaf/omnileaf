import {
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import { serveSampleArt } from "./screens.ts";

function sampleAsking(asked: Readonly<Record<string, string>>) {
  return sampleBackend(
    scenarioFrom(new URLSearchParams({ ...asked, platform: "android" })),
    { emit: () => undefined },
  );
}

testOnlyInItsWebview("android");

test.describe("The sample library's update states on an Android phone", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
    await serveSampleArt(page);
  });

  test.describe("with an update available", () => {
    test.use({
      backend: sampleAsking({ content: "designs", updates: "available" }),
    });

    test("draws the banner over the Library and on About, with the update rows", async ({
      page,
    }) => {
      await page.goto("/");
      const banner = page.getByRole("status", {
        name: "Omnileaf 0.2.0 is available",
      });

      await expect(banner).toContainText(
        "Series pages show Volumes, Chapters and Specials as tabs",
      );
      await expect(
        banner.getByRole("button", { name: "View release" }),
      ).toBeVisible();
      await expect(
        banner.getByRole("button", { name: "Not now" }),
      ).toBeVisible();

      await banner
        .getByRole("button", { name: "More for this notice" })
        .click();

      await expect(
        page.getByRole("menuitem", { name: "Skip this version" }),
      ).toBeVisible();

      await page.goto("/settings/about");

      await expect(
        page.getByRole("status", { name: "Omnileaf 0.2.0 is available" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Check for updates/ }),
      ).toBeVisible();
      await expect(
        page.getByText("Check for updates automatically"),
      ).toBeVisible();
      await expect(page.getByText("Notes for 0.1.0")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "What’s new in 0.1.0" }),
      ).toHaveCount(0);
    });
  });

  test.describe("with update notices on", () => {
    test.use({ backend: sampleAsking({ updates: "notify" }) });

    test("draws About with the automatic check and the notices switched on", async ({
      page,
    }) => {
      await page.goto("/settings/about");

      await expect(
        page.getByRole("switch", { name: "Check for updates automatically" }),
      ).toBeChecked();
      await expect(
        page.getByRole("switch", { name: "Notify me about updates" }),
      ).toBeChecked();
    });
  });

  test.describe("just after an update", () => {
    test.use({ backend: sampleAsking({ updates: "updated" }) });

    test("opens the What’s new sheet over the Library, and lists the notes on About", async ({
      page,
    }) => {
      await page.goto("/");
      const sheet = page.getByRole("dialog", {
        name: "What’s new in 0.2.0",
      });

      await expect(sheet).toContainText("Series pages show Volumes");
      await expect(
        sheet.getByRole("button", { name: "See all changes" }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Got it" }).click();

      await page.goto("/settings/about/whats-new");

      await expect(
        page.getByRole("heading", { name: "Earlier versions" }),
      ).toBeVisible();
      await expect(page.getByText("Fixes only")).toBeVisible();
      await expect(page.getByText("First release")).toBeVisible();
      await expect(page.getByText("New in 0.2.0")).toBeVisible();
      await expect(page.getByText("Fixed in 0.2.0")).toBeVisible();
    });
  });
});
