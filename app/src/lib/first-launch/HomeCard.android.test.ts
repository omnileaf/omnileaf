import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import HomeCard from "./HomeCard.svelte";

const PHONE = { width: 400, height: 800 } as const;
const ICON_SIZE = 24;

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function renderHomeOnAndroid(
  isChangeOff = false,
  location = "Internal storage",
) {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  return render(HomeCard, {
    title: "Home folder",
    location,
    facts: [{ term: "Keeps", detail: "Progress, categories and backups" }],
    isChangeOff,
  });
}

test("draws the home folder with a 24px Material folder and the row title type", async () => {
  const screen = await renderHomeOnAndroid();

  const icon = screen.container.querySelector('[data-icon="folder"]');
  const title = screen.getByText("Home folder").element();
  const style = getComputedStyle(title);
  const term = getComputedStyle(screen.getByText("Keeps").element());

  expect(icon?.getBoundingClientRect().width).toBe(ICON_SIZE);
  expect(style.letterSpacing).toBe("0.5px");
  expect(style.fontSize).toBe("16px");
  expect(style.lineHeight).toBe("24px");
  expect(term.letterSpacing).toBe("0.5px");
});

test("greys the icon at 38% and the words at 30% while the folder can't be changed", async () => {
  const screen = await renderHomeOnAndroid(true);

  const icon = screen.container.querySelector('[data-icon="folder"]');
  const words = screen.getByText("Home folder").element().parentElement;
  if (icon?.parentElement == null || words === null) {
    throw new Error("the home folder drew no row");
  }

  expect(getComputedStyle(icon.parentElement).opacity).toBe("0.38");
  expect(getComputedStyle(words).opacity).toBe("0.3");
});

function middleOf(part: Element | null | undefined): number {
  if (part == null) {
    throw new Error("the home folder drew no such part");
  }
  const { y, height } = part.getBoundingClientRect();
  return y + height / 2;
}

test.each([
  { where: "the row's middle", path: "on one line", location: "SD card" },
  {
    where: "its name",
    path: "on more lines",
    location: "Internal storage › Documents › Shelves › Omnileaf",
  },
])("draws the folder level with $where with a path $path", async (home) => {
  const screen = await renderHomeOnAndroid(false, home.location);
  const icon = screen.container.querySelector('[data-icon="folder"]');
  const title = screen.getByText("Home folder").element();
  const beside = home.where === "its name" ? title : title.parentElement;

  await expect.poll(() => middleOf(icon) - middleOf(beside)).toBeCloseTo(0, 1);
});
