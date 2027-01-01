import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import { BOOKMARK_NOTE_LIMIT } from "./bookmark-note-drafts.svelte.ts";
import ReaderBookmarkNotesHarness from "./ReaderBookmarkNotesHarness.svelte";

const PHONE = { width: 390, height: 844 };
const TARGET_PX = 44;
const IPAD = { width: 834, height: 1194 };
const TEXT_BUTTON = { "font-size": "14px", "font-weight": "500" };
const SPOKEN_ONLY = 1;
const SAVED_PAGE = 47;
const OTHER_PAGE = 11;
const PICTURE = { width: 32, height: 40 };
const THREE_LINES = 90;
const THREE_LINES_AT_TWICE_THE_SIZE = 168;

async function openNotes(
  platform: Platform = "android",
  pages: readonly number[] = [SAVED_PAGE, OTHER_PAGE],
  size = PHONE,
): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  await render(ReaderBookmarkNotesHarness, { platform, pages });
}

function field() {
  return page.getByRole("textbox", { name: "Note for page 48" });
}

function countSize(): number {
  const count = page.getByText(/characters$/u).element();
  return count.getBoundingClientRect().height;
}

afterEach(() => {
  document.documentElement.style.removeProperty("--system-font-scale");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test.each([
  [10, "hidden"],
  [BOOKMARK_NOTE_LIMIT - 51, "hidden"],
  [BOOKMARK_NOTE_LIMIT - 50, "shown"],
  [BOOKMARK_NOTE_LIMIT, "shown"],
  [BOOKMARK_NOTE_LIMIT + 1, "shown"],
] as const)(
  "keeps the count of a note of %i letters %s and tied to the field",
  async (letters, shown) => {
    await openNotes();

    await field().fill("a".repeat(letters));

    await expect
      .element(field())
      .toHaveAccessibleDescription(
        `${String(letters)} of ${String(BOOKMARK_NOTE_LIMIT)} characters`,
      );
    expect(countSize() > SPOKEN_ONLY).toBe(shown === "shown");
    await expect
      .element(field())
      .toHaveAttribute("aria-invalid", String(letters > BOOKMARK_NOTE_LIMIT));
  },
);

test("heads the note with its page beside a bookmark, over a button as wide as the field", async () => {
  await openNotes();
  const heading = page.getByText("Page 48", { exact: true }).first();
  const save = page.getByRole("button", { name: "Update bookmark" });

  expect(
    heading.element().closest("label")?.querySelector("[data-icon=bookmark]"),
  ).not.toBeNull();
  expect(save.element().getBoundingClientRect().width).toBeCloseTo(
    field().element().getBoundingClientRect().width,
    0,
  );
});

test("sets Cancel edit at the size of the app's other text buttons", async () => {
  await openNotes();
  await field().fill("One");

  const cancel = page.getByRole("button", { name: "Cancel edit" });

  await expect.element(cancel).toHaveStyle(TEXT_BUTTON);
});

test("leaves room for three lines before the note grows", async () => {
  await openNotes();

  const empty = field().element().getBoundingClientRect().height;
  await field().fill("One\nTwo\nThree");
  const full = field().element().getBoundingClientRect().height;

  expect(empty).toBeGreaterThanOrEqual(THREE_LINES);
  expect(full).toBeCloseTo(empty, 0);
});

test("leaves room for three lines of the phone's own larger text", async () => {
  document.documentElement.style.setProperty("--system-font-scale", "2");
  await openNotes();

  expect(
    field().element().getBoundingClientRect().height,
  ).toBeGreaterThanOrEqual(THREE_LINES_AT_TWICE_THE_SIZE);
});

test("shows a small picture of each saved page beside its number", async () => {
  await openNotes();

  for (const saved of [SAVED_PAGE, OTHER_PAGE]) {
    const row = page.getByRole("button", {
      name: new RegExp(`^Page ${String(saved + 1)}\\b`, "u"),
    });
    const picture = row.element().querySelector("img");

    await expect
      .poll(() => picture?.getAttribute("src"))
      .toContain(`page-${String(saved)}'`);
    expect(picture?.getAttribute("alt")).toBe("");
    const box = picture?.getBoundingClientRect();
    expect(box?.width).toBeCloseTo(PICTURE.width, 0);
    expect(box?.height).toBeCloseTo(PICTURE.height, 0);
  }
});

test("keeps the count in view and the pictures out on iOS", async () => {
  await openNotes("ios");

  await field().fill("a".repeat(10));

  expect(countSize()).toBeGreaterThan(SPOKEN_ONLY);
  expect(document.querySelector("img")).toBeNull();
  expect(
    page.getByText("Note for page 48", { exact: true }).elements(),
  ).toHaveLength(1);
});

test("fills an iPhone's main button across the width of the field", async () => {
  await openNotes("ios", [SAVED_PAGE], PHONE);
  const save = page.getByRole("button", { name: "Update bookmark" });
  const { width, height } = save.element().getBoundingClientRect();

  expect(width).toBeCloseTo(field().element().getBoundingClientRect().width, 0);
  expect(height).toBeGreaterThanOrEqual(TARGET_PX);
  await field().fill("One");
  await expect.element(save).toBeEnabled();
  expect(getComputedStyle(save.element()).backgroundColor).toBe(
    resolvedColour("--native-color-button-primary", "backgroundColor"),
  );
});

test("keeps an iPad's main button quiet and as wide as its words", async () => {
  await openNotes("ios", [SAVED_PAGE], IPAD);
  const save = page.getByRole("button", { name: "Update bookmark" });
  const { width, height } = save.element().getBoundingClientRect();

  expect(width).toBeLessThan(
    field().element().getBoundingClientRect().width / 2,
  );
  expect(height).toBeGreaterThanOrEqual(TARGET_PX);
  await field().fill("One");
  await expect.element(save).toBeEnabled();
  expect(getComputedStyle(save.element()).backgroundColor).toBe(
    resolvedColour("--native-color-button-secondary", "backgroundColor"),
  );
});
