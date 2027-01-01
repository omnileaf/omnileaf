import { page } from "vitest/browser";

function endScriptedAnimations(): void {
  for (const animation of document.getAnimations()) {
    if (
      !(animation instanceof CSSAnimation) &&
      !(animation instanceof CSSTransition)
    ) {
      animation.finish();
    }
  }
}

/** Opens the tab that holds a row in a phone's Reading settings, which every wider window and other platform shows as one list without tabs, and puts its panel in place at once. */
export async function showReadingSettingsTab(
  name: "Page" | "Controls" | "Session" | "Notes",
): Promise<void> {
  if (page.getByRole("tablist").elements().length > 0) {
    await page.getByRole("tab", { name, exact: true }).click();
    endScriptedAnimations();
  }
}
