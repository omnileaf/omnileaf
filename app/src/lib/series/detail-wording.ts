import { joinedList } from "#lib/language/joined-list.ts";
import { unitList } from "#lib/language/unit-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { roleWordsWording } from "./creator-role.ts";
import type { ChangedField, EditableField } from "./detail-edits.ts";
import type { PersonChip } from "./person-chips.ts";

const CHANGED_NAMES = {
  cover: () => m.edit_details_changed_cover(),
  title: () => m.edit_details_changed_title(),
  people: () => m.edit_details_changed_people(),
  tags: () => m.edit_details_changed_tags(),
  summary: () => m.edit_details_changed_summary(),
  adultMark: () => m.edit_details_changed_adult_mark(),
} satisfies Record<ChangedField, () => string>;

const USE_FILE_LABELS = {
  title: () => m.edit_details_use_file_title(),
  people: () => m.edit_details_use_file_people(),
  tags: () => m.edit_details_use_file_tags(),
  summary: () => m.edit_details_use_file_summary(),
} satisfies Record<EditableField, () => string>;

const BACK_TO_FILE_TITLES = {
  title: () => m.edit_details_title_back(),
  people: () => m.edit_details_people_back(),
  tags: () => m.edit_details_tags_back(),
  summary: () => m.edit_details_summary_back(),
} satisfies Record<EditableField, () => string>;

export function chipLabel({ name, word }: PersonChip): string {
  return word === null
    ? name
    : m.edit_details_person({ role: roleWordsWording([word]), name });
}

export function removeChipLabel(chip: PersonChip): string {
  return m.edit_details_remove_named({ name: chipLabel(chip) });
}

export function removeFromRoleLabel({ name, word }: PersonChip): string {
  switch (word) {
    case "story":
      return m.edit_details_remove_story({ name });
    case "art":
      return m.edit_details_remove_art({ name });
    case "colours":
      return m.edit_details_remove_colours({ name });
    case "letters":
      return m.edit_details_remove_letters({ name });
    case "cover":
      return m.edit_details_remove_cover({ name });
    case "editing":
      return m.edit_details_remove_editing({ name });
    case "translation":
      return m.edit_details_remove_translation({ name });
    case null:
      return m.edit_details_remove_named({ name });
  }
}

export function fileValuesWording(values: readonly string[]): string {
  return m.edit_details_from_file_listed({
    values: unitList().format(values),
  });
}

export function changedWording(fields: readonly ChangedField[]): string {
  const named = joinedList(fields.map((field) => CHANGED_NAMES[field]()));
  const first = named.at(0)?.toLocaleUpperCase(getLocale()) ?? "";
  return m.edit_details_changed({ fields: `${first}${named.slice(1)}` });
}

export function useFileLabel(field: EditableField): string {
  return USE_FILE_LABELS[field]();
}

export function backToFileTitle(field: EditableField): string {
  return BACK_TO_FILE_TITLES[field]();
}
