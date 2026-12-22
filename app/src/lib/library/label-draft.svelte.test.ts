import { expect, test } from "vitest";

import type { SeriesLabels } from "#lib/ipc/bindings.ts";

import { LabelDraft } from "./label-draft.svelte";

const THREE = 3;

function category(id: string, name: string, holding: number) {
  return {
    category: { id, name },
    holding,
  } as SeriesLabels["categories"][number];
}

function labelsOf(overrides: Partial<SeriesLabels> = {}): SeriesLabels {
  return {
    keepsLabels: true,
    categories: [
      category("c1", "Reading", 3),
      category("c2", "Manga", 2),
      category("c3", "Comics", 0),
    ],
    tags: [
      { tag: "Sea", holding: 3 },
      { tag: "Seinen", holding: 2 },
    ],
    suggestedTags: ["Slice of life", "Letters", "Sea"],
    ...overrides,
  };
}

function loaded(labels: SeriesLabels = labelsOf()): LabelDraft {
  const draft = new LabelDraft(() => THREE);
  draft.load(labels);
  return draft;
}

test("starts each category as held by all, some or none of the series", () => {
  const draft = loaded();

  expect(draft.labels?.categories.map((held) => draft.choiceOf(held))).toEqual([
    "all",
    "some",
    "none",
  ]);
});

test("changes nothing until a choice differs from what the series hold", () => {
  const draft = loaded();

  expect(draft.changes()).toEqual({
    categoriesAdded: [],
    categoriesRemoved: [],
    categoriesCreated: [],
    tagsAdded: [],
    tagsRemoved: [],
  });
});

test("adds a category chosen for all and removes one cleared for all", () => {
  const draft = loaded();

  draft.choices.c2 = "all";
  draft.choices.c1 = "none";
  draft.choices.c3 = "all";

  expect(draft.changes()).toMatchObject({
    categoriesAdded: ["c2", "c3"],
    categoriesRemoved: ["c1"],
  });
});

test("creates a category once however often its name is added", () => {
  const draft = loaded();

  draft.addCategory("  Plan to read ");
  draft.addCategory("Plan to read");
  draft.addCategory("   ");

  expect(draft.created).toEqual(["Plan to read"]);
  expect(draft.changes().categoriesCreated).toEqual(["Plan to read"]);
});

test("shows a tag added to every series and lists it as held by all", () => {
  const draft = loaded();

  draft.addTag(" Letters ");

  expect(draft.tagsShown.at(-1)).toEqual({ tag: "Letters", holding: THREE });
  expect(draft.changes().tagsAdded).toEqual(["Letters"]);
});

test("drops a tag already shown instead of adding it twice", () => {
  const draft = loaded();

  draft.addTag("Sea");
  draft.addTag("");

  expect(draft.changes().tagsAdded).toEqual([]);
});

test("removes a held tag, and bringing it back undoes the removal", () => {
  const draft = loaded();

  draft.removeTag("Seinen");
  expect(draft.tagsShown.map(({ tag }) => tag)).toEqual(["Sea"]);
  expect(draft.changes().tagsRemoved).toEqual(["Seinen"]);

  draft.addTag("Seinen");
  expect(draft.changes().tagsRemoved).toEqual([]);
});

test("forgets a tag added in this sheet instead of removing it from the series", () => {
  const draft = loaded();

  draft.addTag("Letters");
  draft.removeTag("Letters");

  expect(draft.changes()).toMatchObject({ tagsAdded: [], tagsRemoved: [] });
});

test("suggests only the tags not already shown", () => {
  const draft = loaded();

  expect(draft.suggested).toEqual(["Slice of life", "Letters"]);

  draft.addTag("Letters");

  expect(draft.suggested).toEqual(["Slice of life"]);
});

test("treats another spelling of a shown tag as the same tag and keeps the first", () => {
  const draft = loaded();

  draft.addTag("  sEA ");
  draft.addTag("Letters");
  draft.addTag("LETTERS");

  expect(draft.tagsShown.map(({ tag }) => tag)).toEqual([
    "Sea",
    "Seinen",
    "Letters",
  ]);
  expect(draft.changes().tagsAdded).toEqual(["Letters"]);
});

test("removes and brings back a held tag by any of its spellings", () => {
  const draft = loaded();

  draft.removeTag("seinen");
  expect(draft.tagsShown.map(({ tag }) => tag)).toEqual(["Sea"]);
  draft.addTag("SEINEN");

  expect(draft.tagsShown.map(({ tag }) => tag)).toEqual(["Sea", "Seinen"]);
  expect(draft.changes()).toMatchObject({ tagsAdded: [], tagsRemoved: [] });
});

test("forgets an added tag removed by another spelling", () => {
  const draft = loaded();

  draft.addTag("Letters");
  draft.removeTag("letters");

  expect(draft.changes()).toMatchObject({ tagsAdded: [], tagsRemoved: [] });
});

test("suggests no other spelling of a shown tag", () => {
  const draft = loaded(
    labelsOf({ suggestedTags: ["SEA", "sea  ", "Letters"] }),
  );

  expect(draft.suggested).toEqual(["Letters"]);
});

test("starts over when loaded again", () => {
  const draft = loaded();
  draft.addCategory("Plan to read");
  draft.addTag("Letters");
  draft.choices.c3 = "all";

  draft.load(labelsOf());

  expect(draft.created).toEqual([]);
  expect(draft.changes()).toMatchObject({
    categoriesAdded: [],
    tagsAdded: [],
  });
});

test("keeps the category choices made before the tags changed, against the reloaded holdings", () => {
  const draft = loaded();
  draft.choices.c2 = "all";
  draft.choices.c3 = "all";

  draft.reload(
    labelsOf({
      categories: [
        category("c1", "Reading", 1),
        category("c2", "Manga", 2),
        category("c4", "Webtoons", 3),
      ],
    }),
  );

  expect(draft.labels?.categories.map((held) => draft.choiceOf(held))).toEqual([
    "some",
    "all",
    "all",
  ]);
  expect(draft.changes()).toMatchObject({
    categoriesAdded: ["c2"],
    categoriesRemoved: [],
  });
});

test("keeps a new category unless one of its name now exists", () => {
  const draft = loaded();
  draft.addCategory("Plan to read");
  draft.addCategory("Favourites");

  draft.reload(
    labelsOf({
      categories: [
        category("c1", "Reading", 3),
        category("c5", "FAVOURITES", 0),
      ],
    }),
  );

  expect(draft.created).toEqual(["Plan to read"]);
});

test("keeps an added tag the series don't have yet, and drops one they now have", () => {
  const draft = loaded();
  draft.addTag("Letters");
  draft.addTag("Storms");

  draft.reload(
    labelsOf({
      tags: [
        { tag: "Sea", holding: 3 },
        { tag: "letters", holding: 1 },
      ],
    }),
  );

  expect(draft.tagsShown).toEqual([
    { tag: "Sea", holding: 3 },
    { tag: "letters", holding: 1 },
    { tag: "Storms", holding: THREE },
  ]);
  expect(draft.changes().tagsAdded).toEqual(["Storms"]);
});

test("keeps the removal of a tag that is still there, and forgets one already gone", () => {
  const draft = loaded();
  draft.removeTag("Sea");
  draft.removeTag("Seinen");

  draft.reload(
    labelsOf({
      tags: [
        { tag: "SEA", holding: 2 },
        { tag: "Squall", holding: 1 },
      ],
      tagSources: { metadata: "2", personal: {} },
    }),
  );

  expect(draft.tagsShown).toEqual([{ tag: "Squall", holding: 1 }]);
  expect(draft.changes()).toMatchObject({
    tagsRemoved: ["Sea"],
    tagSources: { metadata: "2", personal: {} },
  });
});

test("includes unfinished names in a save without changing the draft", () => {
  const draft = loaded(labelsOf({ tags: [], suggestedTags: [] }));

  const changes = draft.changes({ category: "  Later ", tag: " Aurora " });

  expect(changes).toMatchObject({
    categoriesCreated: ["Later"],
    tagsAdded: ["Aurora"],
  });
  expect(draft.changes()).toMatchObject({
    categoriesCreated: [],
    tagsAdded: [],
  });
});

test("omits unfinished names that match staged labels", () => {
  const draft = loaded();
  draft.addCategory("Plan to read");
  draft.addTag("Letters");

  const changes = draft.changes({
    category: "  PLAN to  read ",
    tag: " letters ",
  });

  expect(changes).toMatchObject({
    categoriesCreated: ["Plan to read"],
    tagsAdded: ["Letters"],
  });
});

test("assigns a matching existing category to all selected series", () => {
  const draft = loaded();

  const changes = draft.changes({ category: " manga ", tag: "" });

  expect(changes).toMatchObject({
    categoriesAdded: ["c2"],
    categoriesCreated: [],
  });
});

test("keeps explicit removals when unfinished names match removed labels", () => {
  const draft = loaded();
  draft.choices.c1 = "none";
  draft.removeTag("Sea");

  const changes = draft.changes({ category: " reading ", tag: " SEA " });

  expect(changes).toMatchObject({
    categoriesRemoved: ["c1"],
    categoriesCreated: [],
    tagsRemoved: ["Sea"],
    tagsAdded: [],
  });
});

test("omits unfinished names that are blank after normalisation", () => {
  const draft = loaded();

  expect(draft.changes({ category: "  ", tag: "\u0085" })).toEqual(
    draft.changes(),
  );
});

test("applies a pending tag held by only some of the selected series", () => {
  const draft = loaded();
  expect(draft.changes({ category: "", tag: " seinen " }).tagsAdded).toEqual([
    "Seinen",
  ]);
  draft.removeTag("Seinen");
  expect(draft.changes({ category: "", tag: "seinen" }).tagsAdded).toEqual([]);
});

test("compares pending names exactly as they will be submitted", () => {
  const draft = loaded();
  draft.choices.c1 = "none";
  draft.removeTag("Sea");
  draft.addCategory("Later");
  expect(
    draft.changes({ category: "\uFEFFReading", tag: "Sea\uFEFF" }),
  ).toEqual(draft.changes());
  expect(draft.changes({ category: "Later\uFEFF", tag: "" })).toEqual(
    draft.changes(),
  );
});
