import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import HomeFolder from "./HomeFolder.svelte";

const PHONE = { width: 390, height: 800 } as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

function middleOf(part: Element | null | undefined): number {
  if (part == null) {
    throw new Error("the home folder drew no such part");
  }
  const { y, height } = part.getBoundingClientRect();
  return y + height / 2;
}

test.each([
  {
    where: "the row's middle",
    path: "on one line",
    location: "SD card/Omnileaf",
  },
  {
    where: "its name",
    path: "on more lines",
    location: "/storage/emulated/0/Documents/Sample Shelves/Omnileaf",
  },
])("draws the drive level with $where with a path $path", async (home) => {
  await page.viewport(PHONE.width, PHONE.height);
  followCorePlatform("android");
  const screen = await render(HomeFolder, {
    platform: "android",
    folders: {
      kind: "loaded",
      home: {
        id: "1" as LibraryFolder["id"],
        kind: "home",
        name: "Omnileaf",
        location: home.location,
        isAvailable: true,
      },
      linked: [],
    },
  });
  const icon = screen.container.querySelector('[data-icon="hard-drive"]');
  const name = screen.getByRole("heading", { name: "Home folder" }).element();
  const beside = home.where === "its name" ? name : name.parentElement;

  await expect.poll(() => middleOf(icon) - middleOf(beside)).toBeCloseTo(0, 1);
});
