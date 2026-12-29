import type { CategoryHeld, LabelChanges } from "#lib/ipc/bindings.ts";

import { afterRemoval, LabelDraft } from "./label-draft.svelte.ts";

/** The choices made and the names being typed, held outside the fields, which a window that crosses a width draws anew. */
export class LabelEditing {
  readonly draft: LabelDraft;
  newCategory = $state("");
  newTag = $state("");
  isSaving = $state(false);
  categoryField = $state<HTMLInputElement | null>(null);
  tagField = $state<HTMLInputElement | null>(null);

  constructor(count: () => number) {
    this.draft = new LabelDraft(count);
  }

  clearFields(): void {
    this.newCategory = "";
    this.newTag = "";
  }

  choose({ category }: CategoryHeld, isChosen: boolean): void {
    if (!isChosen) {
      this.newCategory = afterRemoval(this.newCategory, category.name);
    }
    this.draft.choices[category.id] = isChosen ? "all" : "none";
  }

  dropCreated(name: string): void {
    this.newCategory = afterRemoval(this.newCategory, name);
    this.draft.created = this.draft.created.filter((each) => each !== name);
  }

  dropTag(tag: string): void {
    this.newTag = afterRemoval(this.newTag, tag);
    this.draft.removeTag(tag);
  }

  takeCategory(): void {
    this.draft.addCategory(this.newCategory);
    this.newCategory = "";
    this.categoryField?.focus();
  }

  takeTag(): void {
    this.draft.addTag(this.newTag);
    this.newTag = "";
    this.tagField?.focus();
  }

  changesWithTyped(): LabelChanges {
    return this.draft.changes({
      category: this.newCategory,
      tag: this.newTag,
    });
  }
}
