import type { FakeBackend } from "./fake-backend.ts";
import { expect, test as base } from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES = sampleSeriesId(4);

const test = base.extend<{ sample: FakeBackend }>({
  sample: async ({ platform }, use) => {
    test.skip(platform !== "android", "one platform's editor is enough");
    await use(
      sampleLibraryOn("android", {
        content: "designs-edit-details",
        details: "file",
      }),
    );
  },
  backend: async ({ sample }, use) => {
    await use(sample);
  },
});

test.describe("Edit details on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
  });

  test("keeps everyone else's roles when one person is removed", async ({
    page,
    sample,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);

    await page
      .getByRole("group", { name: "People" })
      .getByRole("button", { name: "Remove Author A as story" })
      .click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(async () => (await sample.seriesDetails(SERIES)).people.edited)
      .toEqual([
        { name: "Author C", roles: ["penciller"] },
        { name: "Author D", roles: ["colourist"] },
        { name: "Author E", roles: ["letterer"] },
        { name: "Author F", roles: ["coverArtist"] },
        { name: "Author G", roles: [] },
        { name: "Author H", roles: ["writer"] },
        { name: "Author J", roles: ["editor"] },
        { name: "Author K", roles: ["inker", "colourist"] },
        { name: "Author L", roles: [] },
        { name: "Author M", roles: ["writer"] },
        { name: "Author N", roles: [] },
      ]);
  });
  test("removes one role of a person's two and keeps the other", async ({
    page,
    sample,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    const people = page.getByRole("group", { name: "People" });

    await people.getByRole("button", { name: "Show all 12" }).click();
    await people
      .getByRole("button", { name: "Remove Author K as art" })
      .click();
    await expect(people.getByText("Colours · Author K")).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(async () =>
        (await sample.seriesDetails(SERIES)).people.edited?.find(
          ({ name }) => name === "Author K",
        ),
      )
      .toEqual({ name: "Author K", roles: ["colourist"] });
  });
});

test.describe("Edit details off Android", () => {
  const offAndroid = base.extend<{ sample: FakeBackend }>({
    sample: async ({ platform }, use) => {
      test.skip(platform === "android", "the Android editor is above");
      await use(
        sampleLibraryOn(platform ?? "linux", {
          content: "designs-edit-details",
          details: "file",
        }),
      );
    },
    backend: async ({ sample }, use) => {
      await use(sample);
    },
  });

  offAndroid.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
  });

  offAndroid(
    "removes one role of a person's two and keeps the other",
    async ({ page, sample }) => {
      await page.goto(`/series/${SERIES}/edit`);
      const people = page.getByRole("group", { name: "People" });

      await people.getByRole("button", { name: "Show all 12" }).click();
      await people
        .getByRole("button", { name: "Remove Art · Author K" })
        .click();
      await expect(
        people.getByRole("button", { name: "Remove Colours · Author K" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Save" }).click();

      await expect
        .poll(async () =>
          (await sample.seriesDetails(SERIES)).people.edited?.find(
            ({ name }) => name === "Author K",
          ),
        )
        .toEqual({ name: "Author K", roles: ["colourist"] });
    },
  );
});
