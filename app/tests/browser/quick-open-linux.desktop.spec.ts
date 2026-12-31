import { expect, test } from "./fixtures.ts";

const SHORTCUTS = {
  linux: "Control+k",
  macos: "Meta+k",
  windows: "Control+k",
} as const;

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`quick open on ${platform}`, () => {
    test.use({ platform, viewport: { width: 1280, height: 800 } });

    test("says what its empty field takes, and sets its headings as sentences", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.keyboard.press(SHORTCUTS[platform]);
      const quickOpen = page.getByRole("dialog", { name: "Quick open" });

      await expect(quickOpen.getByRole("combobox")).toHaveAttribute(
        "placeholder",
        "Search or go to a page",
      );
      await expect(quickOpen.getByText("Actions", { exact: true })).toHaveCSS(
        "text-transform",
        "none",
      );
    });
  });
}
