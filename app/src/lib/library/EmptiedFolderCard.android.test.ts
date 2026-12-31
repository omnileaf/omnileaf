import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import EmptiedFolderCard from "./EmptiedFolderCard.svelte";

const OLD_COMICS: LibraryFolder = {
  id: "3" as LibraryFolder["id"],
  kind: "linked",
  name: "Old comics",
  location: "/storage/emulated/0/Old comics",
  isAvailable: true,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

function cardBody(): Element {
  return (
    document.querySelector("[data-slot=alert-description]") ?? document.body
  );
}

async function bodyTypeOn(
  platform: Platform,
  size: { width: number; height: number },
): Promise<readonly string[]> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  await render(EmptiedFolderCard, {
    folder: OLD_COMICS,
    emptied: "foundEmpty",
    isBusy: false,
    onRescan: () => undefined,
    onRemove: () => undefined,
  });
  const style = getComputedStyle(cardBody());
  return [style.fontSize, style.lineHeight];
}

test("sets a looks-empty card's words in Android's 14px body medium on a phone", async () => {
  expect(await bodyTypeOn("android", { width: 390, height: 844 })).toEqual([
    "14px",
    "20px",
  ]);
});

test("sets a looks-empty card's words at the phone's size on an Android tablet", async () => {
  expect(await bodyTypeOn("android", { width: 820, height: 1180 })).toEqual([
    "14px",
    "20px",
  ]);
});

async function iconColourOn(
  size: { width: number; height: number },
  theme: "light" | "dark",
): Promise<{ icon: string; warning: string; onWarning: string }> {
  document.documentElement.dataset.theme = theme;
  await bodyTypeOn("android", size);
  const card = cardBody().closest("[data-slot=alert]");
  const icon =
    card?.querySelector(":scope > [data-icon], :scope > svg") ?? document.body;
  return {
    icon: getComputedStyle(icon).color,
    warning: resolvedColour("--color-warning", "color"),
    onWarning: resolvedColour("--color-on-warning", "color"),
  };
}

test("draws a looks-empty card's icon in the warning amber on a dark Android phone", async () => {
  const { icon, warning } = await iconColourOn(
    { width: 390, height: 844 },
    "dark",
  );

  expect(icon).toBe(warning);
});

test("keeps a looks-empty card's icon in the warning ink on a light Android phone", async () => {
  const { icon, onWarning } = await iconColourOn(
    { width: 390, height: 844 },
    "light",
  );

  expect(icon).toBe(onWarning);
});

const PHONE = { width: 390, height: 844 };
const NARROW_WINDOWS_CARD = { width: 245, height: 800 };
const TABLET = { width: 820, height: 1180 };

async function cardOn(
  platform: Platform,
  size: { width: number; height: number },
  card: {
    emptied?: "foundEmpty" | "removalFailed";
    isBusy?: boolean;
    onShow?: ((asker: HTMLButtonElement) => void) | undefined;
  } = {},
): Promise<HTMLElement> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  const { container } = await render(EmptiedFolderCard, {
    folder: OLD_COMICS,
    emptied: card.emptied ?? "foundEmpty",
    isBusy: card.isBusy ?? false,
    onRescan: () => undefined,
    onRemove: () => undefined,
    onShow: "onShow" in card ? card.onShow : () => undefined,
  });
  return container;
}

function buttonNames(card: HTMLElement): string[] {
  return [...card.querySelectorAll("button")].map(
    (button) => button.getAttribute("aria-label") ?? button.textContent.trim(),
  );
}

test("offers only Show the folder on an Android phone's looks-empty card, with the drawn sentence", async () => {
  const card = await cardOn("android", PHONE);

  expect(buttonNames(card)).toEqual(["Show the folder, Old comics"]);
  expect(card.querySelector("button")?.textContent.trim()).toBe(
    "Show the folder",
  );
  await expect
    .element(page.getByRole("heading", { name: "Old comics looks empty" }))
    .toBeVisible();
  await expect
    .element(
      page.getByText(
        "Its series are hidden until its books are back. It may have moved, or its drive isn’t connected.",
      ),
    )
    .toBeVisible();
});

test("keeps Remove and Rescan on an Android phone's card for a removal that failed", async () => {
  const card = await cardOn("android", PHONE, { emptied: "removalFailed" });

  expect(buttonNames(card)).toEqual(["Try again", "Rescan"]);
});

test("adds Show the folder after Remove and Rescan on an Android tablet", async () => {
  const card = await cardOn("android", TABLET);

  expect(buttonNames(card)).toEqual([
    "Remove its books",
    "Rescan",
    "Show the folder, Old comics",
  ]);
});

test.each([
  ["macos", "Show in Finder, Old comics"],
  ["windows", "Show in File Explorer, Old comics"],
  ["linux", "Show in folder, Old comics"],
] as const)(
  "adds %s's own Show after Remove and Rescan on a desktop",
  async (platform, show) => {
    const card = await cardOn(platform, { width: 1280, height: 800 });

    expect(buttonNames(card)).toEqual(["Remove its books", "Rescan", show]);
  },
);

test("keeps only Remove and Rescan where the folder cannot be shown", async () => {
  const card = await cardOn("ios", TABLET, { onShow: undefined });

  expect(buttonNames(card)).toEqual(["Remove its books", "Rescan"]);
});

test("gives Show the folder a 48px target on an Android phone", async () => {
  const card = await cardOn("android", PHONE);
  const button = card.querySelector("button") ?? document.body;
  const box = button.getBoundingClientRect();
  const centre = box.left + box.width / 2;

  expect(box.height).toBeLessThan(48);
  expect(button.contains(document.elementFromPoint(centre, box.top - 3))).toBe(
    true,
  );
  expect(
    button.contains(document.elementFromPoint(centre, box.bottom + 3)),
  ).toBe(true);
});

test("hands the Show the folder button to its asker and keeps focus on it", async () => {
  const asked: HTMLButtonElement[] = [];
  await cardOn("android", PHONE, {
    onShow: (asker) => {
      asked.push(asker);
    },
  });
  const show = page.getByRole("button", {
    name: "Show the folder, Old comics",
  });

  await show.click();

  expect(asked).toEqual([show.element()]);
  expect(document.activeElement).toBe(show.element());
});

test("keeps every button inside the card's column when the card is narrow on Windows", async () => {
  const card = await cardOn("windows", NARROW_WINDOWS_CARD);
  const actions =
    card.querySelector("[data-slot=alert-actions]") ?? document.body;
  const edge = actions.getBoundingClientRect().right;

  const rights = [...actions.querySelectorAll("button")].map(
    (button) => button.getBoundingClientRect().right,
  );

  expect(rights).toHaveLength(3);
  for (const right of rights) {
    expect(right).toBeLessThanOrEqual(edge + 0.5);
  }
});

test("draws Show the folder's icon at 20px on an Android phone, as its button's icons are", async () => {
  const card = await cardOn("android", PHONE);
  const icon =
    card.querySelector("button [data-icon=folder-open]") ?? document.body;

  const box = icon.getBoundingClientRect();

  expect([box.width, box.height]).toEqual([20, 20]);
});

test("keeps the removal-failed card's buttons where they sit on an Android phone", async () => {
  const card = await cardOn("android", PHONE, { emptied: "removalFailed" });
  const actions = card.querySelector("[data-slot=alert-actions]") ?? card;
  const description =
    card.querySelector("[data-slot=alert-description]") ?? card;

  const style = getComputedStyle(actions);

  expect(actions.getBoundingClientRect().left).toBe(
    description.getBoundingClientRect().left,
  );
  expect(style.marginBlockStart).toBe(spacing("--spacing-sm"));
});

function spacing(token: string): string {
  const probe = document.createElement("div");
  probe.style.marginBlockStart = `var(${token})`;
  document.body.append(probe);
  const length = getComputedStyle(probe).marginBlockStart;
  probe.remove();
  return length;
}

test.each([
  ["an Android phone", "android", PHONE],
  ["a desktop", "linux", { width: 1280, height: 800 }],
] as const)(
  "disables Show the folder with the other buttons while busy on %s",
  async (_name, platform, size) => {
    const card = await cardOn(platform, size, { isBusy: true });

    const enabled = [...card.querySelectorAll("button")].filter(
      (button) => !button.disabled,
    );

    expect(enabled).toEqual([]);
  },
);

function partOf(card: HTMLElement, slot: string): DOMRect {
  const part = card.querySelector(`[data-slot=${slot}]`);
  if (part === null) {
    throw new Error(`the card has no ${slot}`);
  }
  return part.getBoundingClientRect();
}

test.each(["light", "dark"] as const)(
  "draws a looks-empty card's sentence in the warning ink on a %s Android phone",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    await cardOn("android", PHONE);

    expect(getComputedStyle(cardBody()).color).toBe(
      resolvedColour("--color-on-warning", "color"),
    );
  },
);

test("sets a looks-empty card's title on its own 20px line, the sentence 4px under it and Show the folder 8px under that on an Android phone", async () => {
  const card = await cardOn("android", PHONE);
  const title = partOf(card, "alert-title");
  const sentence = partOf(card, "alert-description");
  const actions = partOf(card, "alert-actions");

  expect({
    title: title.height,
    sentence: sentence.top - title.bottom,
    actions: actions.top - sentence.bottom,
  }).toEqual({ title: 20, sentence: 4, actions: 8 });
});

test("sets a looks-empty card's sentence in the phone's ink on an Android tablet", async () => {
  document.documentElement.dataset.theme = "light";
  await cardOn("android", TABLET);

  expect(getComputedStyle(cardBody()).color).toBe(
    resolvedColour("--color-on-warning", "color"),
  );
});
