import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
    onRemoved: () => undefined,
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

test.each([
  ["android", "Remove Author G as translation"],
  ["ios", "Remove Translation · Author G"],
] as const)(
  "chips a translator under Translation on %s, removed as %s",
  async (look, removeName) => {
    const { people } = await fieldsOn(look, [
      { name: "Author G", roles: ["translator"] },
    ]);

    expect(chipWords(people.element())).toEqual(["Translation · Author G"]);
    await expect
      .element(page.getByRole("button", { name: removeName, exact: true }))
      .toBeInTheDocument();
  },
);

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

async function openAddPerson(look: "android" | "ios") {
  const fields = await fieldsOn(look);
  await fields.people.getByRole("button", { name: "Add a person" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  await expect.element(dialog).toBeVisible();
  return { ...fields, dialog };
}

async function chooseRole(look: "android" | "ios", role: string) {
  const choice = page.getByRole("combobox", { name: "Role" });
  if (look === "ios") {
    await choice.selectOptions(role);
    return;
  }
  await choice.click();
  await page.getByRole("option", { name: role, exact: true }).click();
}

test.each(["android", "ios"] as const)(
  "adds a person with the role chosen in the %s dialog",
  async (look) => {
    const { onDraft, dialog } = await openAddPerson(look);
    const name = dialog.getByRole("textbox", { name: "Name" });
    const add = dialog.getByRole("button", { name: "Add", exact: true });

    await expect.poll(() => document.activeElement).toBe(name.element());
    await expect.element(add).toHaveAttribute("aria-disabled", "true");
    await name.fill("Author Z");
    await expect.element(add).toHaveAttribute("aria-disabled", "true");
    await chooseRole(look, "Letters");
    await expect.element(add).not.toHaveAttribute("aria-disabled");
    await name.click();
    await userEvent.keyboard("{Enter}");

    expect(onDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        people: [...PEOPLE, { name: "Author Z", roles: ["letterer"] }],
      }),
    );
    await expect.element(dialog).not.toBeInTheDocument();
    await expect
      .poll(() => document.activeElement?.textContent.trim())
      .toBe("Add a person");
  },
);

test("lists the seven role words in the edit list's order, with nothing chosen", async () => {
  await openAddPerson("android");
  const role = page.getByRole("combobox", { name: "Role" });

  await expect.element(role).toHaveTextContent("Choose a role");
  await role.click();

  await expect
    .poll(() =>
      [...document.querySelectorAll("[role=option]")].map((option) =>
        option.textContent.trim(),
      ),
    )
    .toEqual([
      "Story",
      "Art",
      "Colours",
      "Letters",
      "Cover",
      "Translation",
      "Editing",
    ]);
});

test.each(["android", "ios"] as const)(
  "closes the %s dialog with Escape and adds no one",
  async (look) => {
    const { onDraft, dialog } = await openAddPerson(look);

    await dialog.getByRole("textbox", { name: "Name" }).fill("Author Z");
    await userEvent.keyboard("{Escape}");

    await expect.element(dialog).not.toBeInTheDocument();
    expect(onDraft).not.toHaveBeenCalled();
    await expect
      .poll(() => document.activeElement?.textContent.trim())
      .toBe("Add a person");
  },
);

test("closes with Cancel and adds no one", async () => {
  const { onDraft, dialog } = await openAddPerson("android");

  await dialog.getByRole("textbox", { name: "Name" }).fill("Author Z");
  await chooseRole("android", "Story");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  expect(onDraft).not.toHaveBeenCalled();
});

test("adds a listed person's new role to them, not a second person", async () => {
  const { onDraft, dialog } = await openAddPerson("android");

  await dialog.getByRole("textbox", { name: "Name" }).fill("Author N");
  await chooseRole("android", "Editing");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  expect(onDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({
      people: [PEOPLE[0], PEOPLE[1], { name: "Author N", roles: ["editor"] }],
    }),
  );
});

test("adds nothing for a person already listed in that role", async () => {
  const { onDraft, dialog } = await openAddPerson("android");

  await dialog.getByRole("textbox", { name: "Name" }).fill("Author K");
  await chooseRole("android", "Art");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  expect(onDraft).not.toHaveBeenCalled();
});

test("leaves the Enter that ends a composition to the input method", async () => {
  const { onDraft, dialog } = await openAddPerson("android");
  const name = dialog.getByRole("textbox", { name: "Name" });

  await name.fill("Author Z");
  await chooseRole("android", "Story");
  name.element().dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    }),
  );

  await expect.element(dialog).toBeVisible();
  expect(onDraft).not.toHaveBeenCalled();
});

test.each([
  [400, 800],
  [1024, 768],
] as const)(
  "lets every role in the Android menu be tapped at %ipx wide",
  async (width, height) => {
    await openAddPerson("android");
    await page.viewport(width, height);
    await page.getByRole("combobox", { name: "Role" }).click();
    const last = page.getByRole("option", { name: "Translation" });
    await expect.element(last).toBeVisible();
    const menu = page.getByRole("listbox").element();
    for (const animation of menu.getAnimations()) {
      animation.finish();
    }

    const box = last.element().getBoundingClientRect();
    const onTop = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );

    expect(last.element().contains(onTop)).toBe(true);
  },
);
