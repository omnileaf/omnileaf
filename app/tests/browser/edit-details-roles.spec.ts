import type { CDPSession, Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test as base,
  viewportOf,
} from "./fixtures.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES = sampleSeriesId(4);
const MENU_ANCHOR_GAP = 4;
const UNTINTED = "rgba(0, 0, 0, 0)";
const FINGER = 1;
const SCROLL_STEPS = 6;
const SCROLL_PX = 120;
const TALL_ENOUGH_TO_SCROLL = { width: 390, height: 600 };
const TOO_SHORT_FOR_THE_LIST = { width: 390, height: 380 };
const LANDSCAPE = { width: 844, height: 390 };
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

async function settled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation.playState === "running" &&
                animation.timeline === document.timeline,
            ).length,
      ),
    )
    .toBe(0);
}

interface OpenRoles {
  readonly dialog: Locator;
  readonly list: Locator;
  readonly closed: Awaited<ReturnType<typeof boxOf>>;
}

async function tapOpenRoles(page: Page): Promise<OpenRoles> {
  await page.goto(`/series/${SERIES}/edit`);
  await page
    .getByRole("group", { name: "People" })
    .getByRole("button", { name: "Add a person" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  await expect(dialog).toBeVisible();
  await settled(page);
  const closed = await boxOf(dialog);
  await dialog.getByRole("combobox", { name: "Role" }).tap();
  const list = page.getByRole("listbox", { name: "Role" });
  await expect(list).toBeVisible();
  await settled(page);
  return { dialog, list, closed };
}

function centreOf(box: Awaited<ReturnType<typeof boxOf>>): {
  x: number;
  y: number;
} {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function fingerAt(
  session: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd",
  at: { x: number; y: number },
): Promise<void> {
  await session.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ id: FINGER, ...at }],
  });
}

async function expectOnScreen(page: Page, shown: Locator): Promise<void> {
  const box = await boxOf(shown);
  const screen = viewportOf(page);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(screen.height);
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
}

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

  test("grows the dialog around the open role list, keeping Cancel and Add clear and the page behind still", async ({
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
    await settled(page);
    const before = await boxOf(behind);
    const role = dialog.getByRole("combobox", { name: "Role" });

    await role.click();
    const list = page.getByRole("listbox", { name: "Role" });
    await expect(list).toBeVisible();
    await settled(page);

    const field = await boxOf(role);
    const listBox = await boxOf(list);
    const cancel = await boxOf(dialog.getByRole("button", { name: "Cancel" }));
    const dialogBox = await boxOf(dialog);
    expect(listBox.y).toBeCloseTo(field.y + field.height + MENU_ANCHOR_GAP, 0);
    expect(cancel.y).toBeGreaterThanOrEqual(listBox.y + listBox.height);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(
      viewportOf(page).height,
    );
    expect(await boxOf(behind)).toEqual(before);
  });

  test("highlights no role when the list opens from a tap, and lands the first arrow key on the first", async ({
    page,
  }) => {
    const { list } = await tapOpenRoles(page);

    await expect(list.locator("[data-highlighted]")).toHaveCount(0);
    await expect(list.getByRole("option", { name: "Story" })).toHaveCSS(
      "background-color",
      UNTINTED,
    );

    await page.keyboard.press("ArrowDown");

    await expect(list.locator("[data-highlighted]")).toHaveText("Story");
  });

  test("moves focus and the focused look from Name to Role when a finger opens the role list, and back to Role when it closes", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES}/edit`);
    await page
      .getByRole("group", { name: "People" })
      .getByRole("button", { name: "Add a person" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    await expect(dialog).toBeVisible();
    await settled(page);
    const name = dialog.getByRole("textbox", { name: "Name" });
    const role = dialog.getByRole("combobox", { name: "Role" });
    const nameField = dialog.locator("[data-slot=outlined-field]", {
      has: page.getByRole("textbox", { name: "Name" }),
    });
    const nameLabel = nameField.locator("label");
    await name.fill("Person A");
    await expect(name).toBeFocused();
    const restingEdge = await role.evaluate(
      (element) => getComputedStyle(element).boxShadow,
    );
    const restingLabel = await dialog
      .locator("[data-slot=outlined-select] label")
      .evaluate((element) => getComputedStyle(element).color);
    const session = await page.context().newCDPSession(page);
    const roleAt = centreOf(await boxOf(role));

    await fingerAt(session, "touchStart", roleAt);
    await fingerAt(session, "touchEnd", roleAt);
    const list = page.getByRole("listbox", { name: "Role" });
    await expect(list).toBeVisible();
    await settled(page);

    await expect(name).not.toBeFocused();
    await expect(nameField).toHaveCSS("box-shadow", "none");
    await expect(nameLabel).toHaveCSS("color", restingLabel);
    await expect(role).not.toHaveCSS("box-shadow", restingEdge);

    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(role).toBeFocused();
  });

  test("keeps every role untinted while a finger presses one, then picks it", async ({
    page,
  }) => {
    const { dialog, list } = await tapOpenRoles(page);
    const session = await page.context().newCDPSession(page);
    const editing = await boxOf(list.getByRole("option", { name: "Editing" }));

    await fingerAt(session, "touchStart", centreOf(editing));
    await page.evaluate(
      () =>
        new Promise((done) => {
          requestAnimationFrame(() => requestAnimationFrame(done));
        }),
    );

    await expect(list.locator("[data-highlighted]")).toHaveCount(0);
    await expect(list.getByRole("option", { name: "Story" })).toHaveCSS(
      "background-color",
      UNTINTED,
    );
    await fingerAt(session, "touchEnd", centreOf(editing));
    await expect(dialog.getByRole("combobox", { name: "Role" })).toHaveText(
      "Editing",
    );
  });

  test("keeps every role untinted while a finger scrolls the list", async ({
    page,
  }) => {
    await page.setViewportSize(TALL_ENOUGH_TO_SCROLL);
    const { list } = await tapOpenRoles(page);
    const viewport = list.locator("[data-select-viewport]");
    const session = await page.context().newCDPSession(page);
    const start = centreOf(await boxOf(list));

    await fingerAt(session, "touchStart", start);
    for (let step = 1; step <= SCROLL_STEPS; step += 1) {
      await fingerAt(session, "touchMove", {
        x: start.x,
        y: start.y - (SCROLL_PX * step) / SCROLL_STEPS,
      });
    }
    await fingerAt(session, "touchEnd", start);

    await expect
      .poll(() => viewport.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(list).toBeVisible();
    await expect(list.locator("[data-highlighted]")).toHaveCount(0);
    await expect(list.getByRole("option", { name: "Story" })).toHaveCSS(
      "background-color",
      UNTINTED,
    );
  });

  test("returns the dialog to its size once the list closes", async ({
    page,
  }) => {
    const { dialog, closed } = await tapOpenRoles(page);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await settled(page);

    expect(await boxOf(dialog)).toEqual(closed);
  });

  test("opens the list over the dialog as before when the whole list can't fit in it", async ({
    page,
  }) => {
    await page.setViewportSize(TOO_SHORT_FOR_THE_LIST);
    const { dialog, list, closed } = await tapOpenRoles(page);

    expect(await boxOf(dialog)).toEqual(closed);
    await expectOnScreen(page, list);
    expect((await boxOf(list)).height).toBeGreaterThan(
      (await boxOf(list.getByRole("option").first())).height,
    );
  });

  for (const [where, arrange] of [
    [
      "sideways",
      async (page: Page) => {
        await page.setViewportSize(LANDSCAPE);
      },
    ],
    [
      "at the largest text",
      async (page: Page) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
      },
    ],
  ] as const) {
    test(`keeps the open list and the dialog on screen, and Cancel and Add clear, ${where}`, async ({
      page,
    }) => {
      await arrange(page);
      const { dialog, list, closed } = await tapOpenRoles(page);

      const opened = await boxOf(dialog);
      await expectOnScreen(page, list);
      await expectOnScreen(page, dialog);
      if (opened.height > closed.height) {
        const listBox = await boxOf(list);
        expect(
          (await boxOf(dialog.getByRole("button", { name: "Cancel" }))).y,
        ).toBeGreaterThanOrEqual(listBox.y + listBox.height);
      } else {
        expect(opened).toEqual(closed);
      }
    });
  }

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
