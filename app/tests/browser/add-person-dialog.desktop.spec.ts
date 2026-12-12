import type { Locator, Page } from "@playwright/test";

import { expect, openFakeApp, platformsShownBy, test } from "./fixtures.ts";
import { SCREENS, visit } from "./screens.ts";

const screen = SCREENS.find(
  ({ name }) => name === "series details adding a person",
);

function addingScreen() {
  if (screen === undefined) {
    throw new Error("no screen named series details adding a person");
  }
  return screen;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("the element drew no box");
  }
  return box;
}

async function holdsStillWhile(
  page: Page,
  act: () => Promise<void>,
): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  const behind = page.getByRole("heading", { name: "Edit details" });
  const [dialogBefore, behindBefore] = await Promise.all([
    boxOf(dialog),
    boxOf(behind),
  ]);
  await act();
  expect(await boxOf(dialog)).toEqual(dialogBefore);
  expect(await boxOf(behind)).toEqual(behindBefore);
}

test("adds a person through the dialog with the dialog and the page behind holding still", async ({
  browser,
  browserName,
  hasTouch,
}) => {
  for (const platform of platformsShownBy({ browserName, hasTouch })) {
    await test.step(`on ${platform}`, async () => {
      const context = await browser.newContext();
      try {
        const page = await openFakeApp(
          context,
          addingScreen().backend(platform),
        );
        await visit(page, addingScreen(), platform);
        const dialog = page.getByRole("dialog", { name: "Add a person" });
        const people = page.getByRole("group", { name: "People" });

        await holdsStillWhile(page, async () => {
          await dialog.getByRole("textbox", { name: "Name" }).fill("Author Z");
          await dialog
            .getByRole("combobox", { name: "Role" })
            .selectOption({ label: "Letters" });
        });
        await dialog.getByRole("button", { name: "Add", exact: true }).click();

        await expect(dialog).toHaveCount(0);
        await expect(
          people.getByRole("button", { name: "Remove Letters · Author Z" }),
        ).toBeVisible();

        await people.getByRole("button", { name: "Add a person" }).click();
        await dialog.getByRole("textbox", { name: "Name" }).fill("Author Y");
        await dialog.getByRole("button", { name: "Cancel" }).click();

        await expect(dialog).toHaveCount(0);
        await expect(people.getByText("Author Y")).toHaveCount(0);
      } finally {
        await context.close();
      }
    });
  }
});
