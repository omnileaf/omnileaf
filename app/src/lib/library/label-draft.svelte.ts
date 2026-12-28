import { SvelteSet } from "svelte/reactivity";

import type {
  CategoryHeld,
  LabelChanges,
  SeriesLabels,
  TagHeld,
} from "#lib/ipc/bindings.ts";

import { labelKey } from "./label-key.ts";

export type CategoryChoice = "all" | "some" | "none";

interface PendingLabels {
  readonly category: string;
  readonly tag: string;
}

export type LabelKind = "category" | "tag";

export class LabelDraft {
  labels = $state<SeriesLabels | undefined>();
  choices = $state<Record<string, CategoryChoice>>({});
  created = $state<string[]>([]);

  #tagsAdded = $state<string[]>([]);
  #tagsRemoved = $state<string[]>([]);
  readonly #accepted = {
    category: new SvelteSet<string>(),
    tag: new SvelteSet<string>(),
  };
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
    this.#accepted.category.clear();
    this.#accepted.tag.clear();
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
    const created = appendNewLabel(this.created, name);
    if (created !== this.created) {
      this.#accepted.category.add(labelKey(name.trim()));
      this.created = created;
    }
  }

  addTag(tag: string): void {
    const name = tag.trim();
    if (name === "") {
      return;
    }
    if (hasLabel(this.#tagsRemoved, name)) {
      this.#tagsRemoved = withoutLabel(this.#tagsRemoved, name);
      this.#accepted.tag.add(labelKey(name));
    } else if (
      !hasLabel(
        this.tagsShown.map((shown) => shown.tag),
        name,
      )
    ) {
      this.#tagsAdded = [...this.#tagsAdded, name];
      this.#accepted.tag.add(labelKey(name));
    }
  }

  takeConfirmation(kind: LabelKind, name: string): boolean {
    return this.#accepted[kind].delete(labelKey(name));
  }

  removeTag(tag: string): void {
    if (hasLabel(this.#tagsAdded, tag)) {
      this.#tagsAdded = withoutLabel(this.#tagsAdded, tag);
    } else if (!hasLabel(this.#tagsRemoved, tag)) {
      this.#tagsRemoved = [...this.#tagsRemoved, tag];
    }
  }

  changes(pending?: PendingLabels): LabelChanges {
    const held = this.labels?.categories ?? [];
    const tagSources = this.labels?.tagSources;
    const count = this.#count();
    const pendingCategory = pending?.category.trim() ?? "";
    const pendingTag = pending?.tag.trim() ?? "";
    const categoryKey = labelKey(pendingCategory);
    const matchingCategory =
      categoryKey === "" || hasLabel(this.created, pendingCategory)
        ? undefined
        : held.find(({ category }) => labelKey(category.name) === categoryKey);
    const tagKey = labelKey(pendingTag);
    const heldTag = this.labels?.tags.find(
      ({ tag }) => labelKey(tag) === tagKey,
    );
    const skipTag =
      (heldTag?.holding ?? 0) >= count ||
      hasLabel(this.#tagsRemoved, pendingTag);
    return {
      categoriesAdded: held
        .filter(
          (entry) =>
            entry.holding < count &&
            (this.choiceOf(entry) === "all" ||
              (entry === matchingCategory &&
                (entry.holding === 0 || this.choiceOf(entry) === "some"))),
        )
        .map(({ category }) => category.id),
      categoriesRemoved: held
        .filter(
          ({ category, holding }) =>
            this.choices[category.id] === "none" && holding > 0,
        )
        .map(({ category }) => category.id),
      categoriesCreated:
        matchingCategory === undefined
          ? appendNewLabel(this.created, pendingCategory)
          : this.created,
      tagsAdded: skipTag
        ? this.#tagsAdded
        : appendNewLabel(this.#tagsAdded, heldTag?.tag ?? pendingTag),
      tagsRemoved: this.#tagsRemoved,
      ...(tagSources == null ? {} : { tagSources }),
    };
  }

  static hasChanges(changes: LabelChanges): boolean {
    return [
      changes.categoriesAdded,
      changes.categoriesRemoved,
      changes.categoriesCreated,
      changes.tagsAdded,
      changes.tagsRemoved,
    ].some((names) => names.length > 0);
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

export function afterRemoval(input: string, removed: string): string {
  return labelKey(input.trim()) === labelKey(removed) ? "" : input;
}

function appendNewLabel(names: string[], input: string): string[] {
  const name = input.trim();
  return labelKey(name) === "" || hasLabel(names, name)
    ? names
    : [...names, name];
}

function hasLabel(names: readonly string[], name: string): boolean {
  const key = labelKey(name);
  return names.some((each) => labelKey(each) === key);
}

function withoutLabel(names: readonly string[], name: string): string[] {
  const key = labelKey(name);
  return names.filter((each) => labelKey(each) !== key);
}
