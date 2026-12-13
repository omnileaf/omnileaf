import { CircleAlert, FolderSearch, TriangleAlert } from "@lucide/svelte";

import type { IconName } from "#lib/icons/names.ts";
import type { Glyph } from "#lib/page/glyph.ts";
import { m } from "#lib/paraglide/messages.js";

import type { EmptiedFolder } from "./rescans.svelte";

export type EmptiedFolderAction = "remove" | "rescan" | "show";

export interface EmptiedFolderLook {
  readonly role: "status" | "alert";
  readonly icon: Glyph;
  readonly iconName: IconName;
  readonly nativeIcon: Glyph;
  readonly title: (inputs: { name: string }) => string;
  readonly body: (inputs: { name: string }) => string;
  readonly androidPhoneBody: (inputs: { name: string }) => string;
  readonly remove: () => string;
  readonly actions: readonly EmptiedFolderAction[];
  readonly androidPhoneActions: readonly EmptiedFolderAction[];
}

export const EMPTIED_FOLDER_LOOKS = {
  foundEmpty: {
    role: "status",
    icon: FolderSearch,
    iconName: "folder-search",
    nativeIcon: TriangleAlert,
    title: m.library_found_empty_title,
    body: m.library_found_empty_body,
    androidPhoneBody: m.library_found_empty_body_unchanged,
    remove: m.library_remove_books,
    actions: ["remove", "rescan", "show"],
    androidPhoneActions: ["show"],
  },
  removalFailed: {
    role: "alert",
    icon: CircleAlert,
    iconName: "circle-alert",
    nativeIcon: CircleAlert,
    title: m.library_remove_books_failed,
    body: m.library_remove_books_failed_body,
    androidPhoneBody: m.library_remove_books_failed_body,
    remove: m.library_remove_books_try_again,
    actions: ["remove", "rescan"],
    androidPhoneActions: ["remove", "rescan"],
  },
} satisfies Record<EmptiedFolder, EmptiedFolderLook>;

export function emptiedFolderActions(
  look: EmptiedFolderLook,
  where: { readonly isAndroidPhone: boolean; readonly showsFolder: boolean },
): readonly EmptiedFolderAction[] {
  const actions = where.isAndroidPhone
    ? look.androidPhoneActions
    : look.actions;
  return where.showsFolder
    ? actions
    : actions.filter((action) => action !== "show");
}
