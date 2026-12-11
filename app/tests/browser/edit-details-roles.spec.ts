import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { expect, test as base } from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES = sampleSeriesId(4);
const FILE_PEOPLE = [
  { name: "Author A", roles: ["writer"] },
  { name: "Author C", roles: ["penciller"] },
  { name: "Author D", roles: ["colourist"] },
  { name: "Author E", roles: ["letterer"] },
  { name: "Author F", roles: ["coverArtist"] },
  { name: "Author G", roles: ["translator"] },
  { name: "Author H", roles: ["writer"] },
  { name: "Author J", roles: ["editor"] },
  { name: "Author K", roles: ["inker", "colourist"] },
  { name: "Author L", roles: [] },
  { name: "Author M", roles: ["writer"] },
  { name: "Author N", roles: [] },
];
const WITH_K_COLOURING_ONLY = FILE_PEOPLE.map((person) =>
  person.name === "Author K" ? { ...person, roles: ["colourist"] } : person,
);
const WITH_Z_TRANSLATING_FOR_G = [
  ...FILE_PEOPLE.filter((person) => person.name !== "Author G"),
  { name: "Author Z", roles: ["translator"] },
];
const WITH_Z_IN_TWO_ROLES = [
  ...FILE_PEOPLE,
  { name: "Author Z", roles: ["letterer", "coverArtist"] },
];

async function savedPeople(sample: FakeBackend) {
  return (await sample.seriesDetails(SERIES)).people.edited;
}

async function addPerson(
  page: Page,
  name: string,
  role: string,
  isAndroid: boolean,
): Promise<void> {
  await page
    .getByRole("group", { name: "People" })
    .getByRole("button", { name: "Add a person" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  const roles = dialog.getByRole("combobox", { name: "Role" });
  if (isAndroid) {
    await roles.click();
    await page.getByRole("option", { name: role, exact: true }).click();
  } else {
    await roles.selectOption({ label: role });
  }
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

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
      .poll(async () => savedPeople(sample))
      .toEqual(FILE_PEOPLE.slice(1));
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
      .poll(async () => savedPeople(sample))
      .toEqual(WITH_K_COLOURING_ONLY);
  });
  test("adds a person in two roles and saves both as stored roles", async ({
    page,
    sample,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    const people = page.getByRole("group", { name: "People" });

    await addPerson(page, "Author Z", "Letters", true);
    await addPerson(page, "Author Z", "Cover", true);
    await expect(
      people.getByRole("button", { name: "Add a person" }),
    ).toBeFocused();
    await people.getByRole("button", { name: "Show all 13" }).click();
    await expect(people.getByText("Letters · Author Z")).toBeVisible();
    await expect(people.getByText("Cover · Author Z")).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(async () => savedPeople(sample))
      .toEqual(WITH_Z_IN_TWO_ROLES);
  });

  test("removes the file's translator and adds another under Translation", async ({
    page,
    sample,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    const people = page.getByRole("group", { name: "People" });

    await expect(people.getByText("Translation · Author G")).toBeVisible();
    await people
      .getByRole("button", { name: "Remove Author G as translation" })
      .click();
    await addPerson(page, "Author Z", "Translation", true);
    await page.getByRole("button", { name: "Save" }).click();

    await expect
      .poll(async () => savedPeople(sample))
      .toEqual(WITH_Z_TRANSLATING_FOR_G);
  });

  test("keeps the dialog and the page behind still while the role menu opens", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    await page
      .getByRole("group", { name: "People" })
      .getByRole("button", { name: "Add a person" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    const behind = page.getByRole("heading", { name: "Edit details" });
    await expect(dialog).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter((animation) => animation.playState === "running").length,
        ),
      )
      .toBe(0);
    const before = [await dialog.boundingBox(), await behind.boundingBox()];

    await dialog.getByRole("combobox", { name: "Role" }).click();
    await expect(page.getByRole("option", { name: "Editing" })).toBeVisible();

    expect([await dialog.boundingBox(), await behind.boundingBox()]).toEqual(
      before,
    );
  });

  test("adds no one when the dialog is left with Cancel or Back", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    const people = page.getByRole("group", { name: "People" });
    const dialog = page.getByRole("dialog", { name: "Add a person" });

    for (const leave of [
      () => dialog.getByRole("button", { name: "Cancel" }).click(),
      () => page.goBack(),
    ]) {
      await people.getByRole("button", { name: "Add a person" }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Author Z");
      await leave();
      await expect(dialog).toHaveCount(0);
    }

    await expect(
      page.getByRole("heading", { name: "Edit details" }),
    ).toBeVisible();
    await expect(people.getByText("Author Z")).toHaveCount(0);
  });
});

test.describe("Edit details off Android", { tag: "@native" }, () => {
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
        .poll(async () => savedPeople(sample))
        .toEqual(WITH_K_COLOURING_ONLY);
    },
  );
  offAndroid(
    "adds a person in two roles and saves both as stored roles",
    async ({ page, sample }) => {
      await page.goto(`/series/${SERIES}/edit`);
      const people = page.getByRole("group", { name: "People" });

      await addPerson(page, "Author Z", "Letters", false);
      await addPerson(page, "Author Z", "Cover", false);
      await people.getByRole("button", { name: "Show all 13" }).click();
      await expect(
        people.getByRole("button", { name: "Remove Letters · Author Z" }),
      ).toBeVisible();
      await expect(
        people.getByRole("button", { name: "Remove Cover · Author Z" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Save" }).click();

      await expect
        .poll(async () => savedPeople(sample))
        .toEqual(WITH_Z_IN_TWO_ROLES);
    },
  );

  offAndroid(
    "removes the file's translator and adds another under Translation",
    async ({ page, sample }) => {
      await page.goto(`/series/${SERIES}/edit`);
      const people = page.getByRole("group", { name: "People" });

      await people
        .getByRole("button", { name: "Remove Translation · Author G" })
        .click();
      await addPerson(page, "Author Z", "Translation", false);
      await page.getByRole("button", { name: "Save" }).click();

      await expect
        .poll(async () => savedPeople(sample))
        .toEqual(WITH_Z_TRANSLATING_FOR_G);
    },
  );

  offAndroid(
    "adds no one when the dialog is left with Escape",
    async ({ page }) => {
      await page.goto(`/series/${SERIES}/edit`);
      const people = page.getByRole("group", { name: "People" });
      const dialog = page.getByRole("dialog", { name: "Add a person" });

      await people.getByRole("button", { name: "Add a person" }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Author Z");
      await page.keyboard.press("Escape");

      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
      await expect(people.getByText("Author Z")).toHaveCount(0);
    },
  );
});
