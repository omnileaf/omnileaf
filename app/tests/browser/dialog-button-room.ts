import type { Locator } from "@playwright/test";

/** Leaves the buttons a row that holds only the wider one, as wider letters or longer words would. */
export async function leaveRoomForOneButton(row: Locator): Promise<void> {
  await row.evaluate((element) => {
    const widths = [...element.children].map(
      (child) => child.getBoundingClientRect().width,
    );
    element.style.inlineSize = `${String(Math.ceil(Math.max(...widths)))}px`;
  });
}
