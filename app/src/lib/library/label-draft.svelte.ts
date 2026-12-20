import type {
  CategoryHeld,
  LabelChanges,
  SeriesLabels,
  TagHeld,
} from "#lib/ipc/bindings.ts";

import { labelKey } from "./label-key.ts";

export type CategoryChoice = "all" | "some" | "none";

export class LabelDraft {
  labels = $state<SeriesLabels | undefined>();
  choices = $state<Record<string, CategoryChoice>>({});
  created = $state<string[]>([]);

  #tagsAdded = $state<string[]>([]);
  #tagsRemoved = $state<string[]>([]);
  readonly #count: () => number;

  constructor(count: () => number) {
    this.#count = count;
  }

  get tagsShown(): TagHeld[] {
    return [
      ...(this.labels?.tags ?? []).filter(
        ({ tag }) => !hasLabel(this.#tagsRemoved, tag),
      ),
      ...this.#tagsAdded.map((tag) => ({ tag, holding: this.#count() })),
    ];
  }

  get suggested(): string[] {
    const shown = this.tagsShown.map(({ tag }) => tag);
    const suggested = this.labels?.suggestedTags ?? [];
    return suggested.filter(
      (tag, index) =>
        !hasLabel(shown, tag) && !hasLabel(suggested.slice(0, index), tag),
    );
  }

  load(labels: SeriesLabels | undefined): void {
    this.labels = labels;
    this.choices = Object.fromEntries(
      (labels?.categories ?? []).map((held) => [
        held.category.id,
        this.#startingChoice(held),
      ]),
    );
    this.created = [];
    this.#tagsAdded = [];
    this.#tagsRemoved = [];
  }

  reload(labels: SeriesLabels): void {
    const chosen = this.#chosenCategories();
    const created = this.created;
    const added = this.#tagsAdded;
    const removed = this.#tagsRemoved;
    this.load(labels);
    const categoryNames = labels.categories.map(
      ({ category }) => category.name,
    );
    const tags = labels.tags.map(({ tag }) => tag);
    this.choices = {
      ...this.choices,
      ...Object.fromEntries(
        Object.entries(chosen).filter(([id]) => id in this.choices),
      ),
    };
    this.created = created.filter((name) => !hasLabel(categoryNames, name));
    this.#tagsAdded = added.filter((tag) => !hasLabel(tags, tag));
    this.#tagsRemoved = removed.filter((tag) => hasLabel(tags, tag));
  }

  choiceOf({ category }: CategoryHeld): CategoryChoice {
    return this.choices[category.id] ?? "none";
  }

  addCategory(name: string): void {
    const trimmed = name.trim();
    if (trimmed !== "" && !this.created.includes(trimmed)) {
      this.created = [...this.created, trimmed];
    }
  }

  addTag(tag: string): void {
    const name = tag.trim();
    if (name === "") {
      return;
    }
    if (hasLabel(this.#tagsRemoved, name)) {
      this.#tagsRemoved = withoutLabel(this.#tagsRemoved, name);
    } else if (
      !hasLabel(
        this.tagsShown.map((shown) => shown.tag),
        name,
      )
    ) {
      this.#tagsAdded = [...this.#tagsAdded, name];
    }
  }

  removeTag(tag: string): void {
    if (hasLabel(this.#tagsAdded, tag)) {
      this.#tagsAdded = withoutLabel(this.#tagsAdded, tag);
    } else if (!hasLabel(this.#tagsRemoved, tag)) {
      this.#tagsRemoved = [...this.#tagsRemoved, tag];
    }
  }

  changes(): LabelChanges {
    const held = this.labels?.categories ?? [];
    const tagSources = this.labels?.tagSources;
    const count = this.#count();
    return {
      categoriesAdded: held
        .filter(
          ({ category, holding }) =>
            this.choices[category.id] === "all" && holding < count,
        )
        .map(({ category }) => category.id),
      categoriesRemoved: held
        .filter(
          ({ category, holding }) =>
            this.choices[category.id] === "none" && holding > 0,
        )
        .map(({ category }) => category.id),
      categoriesCreated: this.created,
      tagsAdded: this.#tagsAdded,
      tagsRemoved: this.#tagsRemoved,
      ...(tagSources == null ? {} : { tagSources }),
    };
  }

  #chosenCategories(): Record<string, CategoryChoice> {
    return Object.fromEntries(
      (this.labels?.categories ?? [])
        .filter((held) => this.choiceOf(held) !== this.#startingChoice(held))
        .map((held) => [held.category.id, this.choiceOf(held)]),
    );
  }

  #startingChoice({ holding }: CategoryHeld): CategoryChoice {
    if (holding === 0) {
      return "none";
    }
    return holding >= this.#count() ? "all" : "some";
  }
}

function hasLabel(names: readonly string[], name: string): boolean {
  const key = labelKey(name);
  return names.some((each) => labelKey(each) === key);
}

function withoutLabel(names: readonly string[], name: string): string[] {
  const key = labelKey(name);
  return names.filter((each) => labelKey(each) !== key);
}
