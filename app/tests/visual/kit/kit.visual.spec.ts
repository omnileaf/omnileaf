import { expect, type Locator, type Page, test } from "@playwright/test";

const THEMES = ["light", "dark"] as const;
const SECTIONS = [
  "Buttons",
  "Controls",
  "Lists",
  "Top bar",
  "Covers",
  "Overlays",
  "Tab bar",
] as const;
const FIXED_NOW = new Date("2026-01-15T09:30:00Z");

type Theme = (typeof THEMES)[number];

function baselineName(subject: string, theme: Theme): string {
  return `kit-${subject.toLowerCase().replaceAll(" ", "-")}-${theme}.png`;
}

async function openKitPage(page: Page, theme: Theme): Promise<void> {
  const platform = test.info().project.name;
  await page.clock.setFixedTime(FIXED_NOW);
  await page.goto(`/kit?platform=${platform}&theme=${theme}`);
  await expect(page.locator(":root")).toHaveAttribute("data-theme", theme);
  const covers = page.getByRole("list", { name: "Series" });
  await covers.scrollIntoViewIfNeeded();
  await expect(covers.locator('[aria-checked="true"]')).not.toHaveCount(0);
}

async function readyToShoot(subject: Locator): Promise<void> {
  await subject.scrollIntoViewIfNeeded();
  await subject.page().evaluate(async () => {
    await document.fonts.ready;
    const shown = Array.from(document.images).filter((image) => {
      const box = image.getBoundingClientRect();
      return box.bottom > 0 && box.top < window.innerHeight;
    });
    await Promise.all(shown.map((image) => image.decode()));
  });
}

for (const theme of THEMES) {
  for (const section of SECTIONS) {
    test(`draws the ${section} section in the ${theme} theme`, async ({
      page,
    }) => {
      await openKitPage(page, theme);
      const region = page.getByRole("region", { name: section, exact: true });

      await readyToShoot(region);

      await expect(region).toHaveScreenshot(baselineName(section, theme));
    });
  }

  test(`draws the open sheet in the ${theme} theme`, async ({ page }) => {
    await openKitPage(page, theme);
    await page.getByRole("button", { name: "Open sheet" }).tap();
    const sheet = page.getByRole("dialog", { name: "Volume 3" });
    await expect(sheet).toBeVisible();

    await readyToShoot(sheet);

    await expect(page).toHaveScreenshot(baselineName("sheet", theme));
  });

  test(`draws the open menu in the ${theme} theme`, async ({ page }) => {
    await openKitPage(page, theme);
    await page.getByRole("button", { name: /Sample Series 01/ }).tap();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();

    await readyToShoot(menu);

    await expect(page).toHaveScreenshot(baselineName("menu", theme));
  });
}
