import type { Locator } from "@playwright/test";

/** Types without bringing the field into view first, so the page stays scrolled where it was. */
export async function typeWhereItIs(
  field: Locator,
  text: string,
): Promise<void> {
  await field.evaluate((input, typed) => {
    if (input instanceof HTMLInputElement) {
      input.value = typed;
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
  }, text);
}
