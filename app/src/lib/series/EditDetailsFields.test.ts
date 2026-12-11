import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesDetails, SeriesPerson } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { type DetailDraft, draftOf } from "./detail-edits.ts";
import EditDetailsFields from "./EditDetailsFields.svelte";

const PEOPLE: SeriesPerson[] = [
  { name: "Author A", roles: ["writer", "penciller"] },
  { name: "Author K", roles: ["inker", "colourist"] },
  { name: "Author N", roles: [] },
];

function detailsWith(people: SeriesPerson[]): SeriesDetails {
  return {
    title: { fromFile: "Sample Series 04", source: "files", edited: null },
    people: { fromFile: people, edited: null },
    tags: { fromFile: [], edited: null },
    summary: { fromFile: null, edited: null },
    year: null,
    language: null,
    isMarkedAdult: false,
    isRatedAdult: false,
  };
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

async function fieldsOn(
  look: "android" | "ios",
  people: SeriesPerson[] = PEOPLE,
  draft?: DetailDraft,
) {
  await page.viewport(400, 800);
  followCorePlatform(look);
  const details = detailsWith(people);
  const onDraft = vi.fn<(draft: DetailDraft) => void>();
  await render(EditDetailsFields, {
    details,
    countsAgeRatings: true,
    draft: draft ?? draftOf(details),
    isAndroid: look === "android",
    onDraft,
    offerUndo: () => undefined,
  });
  return { onDraft, people: page.getByRole("group", { name: "People" }) };
}

function chipWords(group: Element): string[] {
  return [...group.children]
    .filter(
      (chip) =>
        chip.matches("[aria-label^='Remove']") ||
        chip.querySelector("[data-chip-remove]") !== null,
    )
    .map((chip) => chip.textContent.replace(/\s+/g, " ").trim());
}

test.each(["android", "ios"] as const)(
  "gives each of a person's roles its own chip on %s",
  async (look) => {
    const { people } = await fieldsOn(look);

    expect(chipWords(people.element())).toEqual([
      "Story · Author A",
      "Art · Author A",
      "Art · Author K",
      "Colours · Author K",
      "Author N",
    ]);
  },
);

test("names an Android chip's remove button by the person and the role", async () => {
  const { people } = await fieldsOn("android");

  const names = [
    ...people.element().querySelectorAll("[data-chip-remove]"),
  ].map((button) => button.getAttribute("aria-label"));

  expect(names).toEqual([
    "Remove Author A as story",
    "Remove Author A as art",
    "Remove Author K as art",
    "Remove Author K as colours",
    "Remove Author N",
  ]);
});

test("keeps the visible words inside an iPhone chip's name", async () => {
  const { people } = await fieldsOn("ios");

  await expect
    .element(people.getByRole("button", { name: "Remove Colours · Author K" }))
    .toBeVisible();
});

test.each([
  ["android", "Remove Author K as art"],
  ["ios", "Remove Art · Author K"],
] as const)(
  "removes only the chip's role on %s and keeps the person under the other",
  async (look, removeName) => {
    const { onDraft, people } = await fieldsOn(look);

    await people.getByRole("button", { name: removeName }).click();

    expect(onDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        people: [
          PEOPLE[0],
          { name: "Author K", roles: ["colourist"] },
          PEOPLE[2],
        ],
      }),
    );
  },
);

test("removes a person whose last role goes", async () => {
  const { onDraft, people } = await fieldsOn("android", [
    { name: "Author H", roles: ["writer"] },
    { name: "Author J", roles: ["editor"] },
  ]);

  await people
    .getByRole("button", { name: "Remove Author J as editing" })
    .click();

  expect(onDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({
      people: [{ name: "Author H", roles: ["writer"] }],
    }),
  );
});

test("shows the first eight people with all their chips, then Show all for everyone", async () => {
  const twelve = Array.from({ length: 12 }, (_, index): SeriesPerson => ({
    name: `Author ${String(index + 1)}`,
    roles: index === 0 ? ["writer", "penciller"] : ["writer"],
  }));
  const { people } = await fieldsOn("android", twelve);

  expect(chipWords(people.element())).toHaveLength(9);
  await expect
    .element(people.getByRole("button", { name: "Show all 12" }))
    .toBeVisible();
});

test("lists the file's people chip by chip once People is edited", async () => {
  const details = detailsWith(PEOPLE);
  await fieldsOn("android", PEOPLE, {
    ...draftOf(details),
    people: [PEOPLE[2] as SeriesPerson],
  });

  await expect
    .element(
      page.getByText(
        "From the file: Story · Author A, Art · Author A, Art · Author K, Colours · Author K, Author N",
      ),
    )
    .toBeVisible();
});
