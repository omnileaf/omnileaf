import { CircleCheck } from "@lucide/svelte";

import { touchResponse } from "#lib/haptics/touch-response.ts";
import { isCoreFailure } from "#lib/errors/core-failure.ts";
import {
  commands,
  type CoverChoice,
  type DetailSubmission,
  type SeriesDetails,
} from "#lib/ipc/bindings.ts";
import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
import { readerReturnsFor } from "#lib/navigation/reader-returns.ts";
import { failureTitleOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
import { m } from "#lib/paraglide/messages.js";

import {
  changesBetween,
  type DetailDraft,
  draftOf,
  editsOf,
} from "./detail-edits.ts";
import type { SeriesId } from "./series-id.ts";

export interface DetailsBeingEdited {
  readonly details: SeriesDetails;
  readonly countsAgeRatings: boolean;
  readonly opened: DetailDraft;
  readonly editor: DetailSubmission["editor"];
  draft: DetailDraft;
  saving: boolean;
  /** The cover the library took last, which a later save leaves as it is. */
  coverKept?: DetailDraft["cover"];
  submission?: {
    readonly fingerprint: string;
    readonly request: DetailSubmission;
  };
}

export type DetailsSaved =
  | { readonly kind: "failed"; readonly said: string | undefined }
  /** The picture placed as the cover was let go before it could be kept. */
  | { readonly kind: "pictureGone" }
  /** The book of the page placed as the cover is another than it was. */
  | { readonly kind: "pageGone" }
  /** No cover can be made of the kind of picture the page placed is. */
  | { readonly kind: "pageUnsupported" }
  | { readonly kind: "saved" }
  | { readonly kind: "savedEarlierDraft" };

const NOTHING_SAID: DetailsSaved = { kind: "failed", said: undefined };

export type DetailsRead =
  | { readonly kind: "read"; readonly editing: DetailsBeingEdited }
  | { readonly kind: "failed"; readonly error: unknown };

export async function detailsToEdit(id: SeriesId): Promise<DetailsRead> {
  const [read, adultContent, editor] = await Promise.all([
    commands.seriesDetails(id),
    commands.libraryAdultContent(),
    commands.beginDetailEdit(id),
  ]);
  if (read.status !== "ok") {
    return { kind: "failed", error: read.error };
  }
  if (editor.status !== "ok") {
    return { kind: "failed", error: editor.error };
  }
  const opened = draftOf(read.data);
  return {
    kind: "read",
    editing: {
      details: read.data,
      editor: editor.data,
      saving: false,
      countsAgeRatings: (adultContent.status === "ok"
        ? adultContent.data
        : NEW_ADULT_CONTENT
      ).countsAgeRatings,
      opened,
      draft: opened,
    },
  };
}

export async function saveDetails(
  id: SeriesId,
  editing: DetailsBeingEdited,
  notices: Notices,
): Promise<DetailsSaved> {
  if (editing.saving) {
    return NOTHING_SAID;
  }
  const respond = touchResponse();
  const draft = editing.draft;
  const edits = editsOf(editing.details, draft);
  const changed = changesBetween(editing.opened, draft);
  const fields = changed.filter((field) => field !== "cover");
  const cover = coverToSend(editing);
  const fingerprint = JSON.stringify({ edits, fields, cover });
  if (editing.submission?.fingerprint !== fingerprint) {
    editing.submission = {
      fingerprint,
      request: {
        editor: editing.editor,
        revision: (editing.submission?.request.revision ?? 0) + 1,
        edits,
        fields,
        cover,
      },
    };
  }

  const saved = await sendSubmission(id, editing, editing.submission.request);
  if (saved.status === "error") {
    const refusal = isCoreFailure(saved.error) ? saved.error.code : undefined;
    if (refusal === "pickedPictureGone") {
      return { kind: "pictureGone" };
    }
    if (refusal === "coverPageGone") {
      return { kind: "pageGone" };
    }
    if (refusal === "coverPageUnsupported") {
      return { kind: "pageUnsupported" };
    }
    return {
      kind: "failed",
      said: failureTitleOf(saved.error, m.edit_details_save_failed()),
    };
  }
  editing.coverKept = draft.cover;
  readerReturnsFor(document).forgetFound();
  if (changed.length > 0) {
    respond("confirm");
  }
  const notice = {
    title: m.edit_details_saved(),
    body: m.edit_details_saved_note(),
    runsIntoTitle: true,
  };
  if (saved.data === null) {
    notices.show({ ...notice, tone: "plain", icon: CircleCheck });
  } else {
    offerLibraryUndo(notices, notice, saved.data, () => {
      readerReturnsFor(document).forgetFound();
    });
  }
  return {
    kind:
      changesBetween(draft, editing.draft).length === 0
        ? "saved"
        : "savedEarlierDraft",
  };
}

function coverToSend({
  draft: { cover },
  coverKept,
}: DetailsBeingEdited): CoverChoice | null {
  if (
    cover === undefined ||
    JSON.stringify(cover) === JSON.stringify(coverKept)
  ) {
    return null;
  }
  return cover === "original" ? { kind: "original" } : cover.choice;
}

async function sendSubmission(
  id: SeriesId,
  editing: DetailsBeingEdited,
  request: DetailSubmission,
): ReturnType<typeof commands.editSeriesDetailsUndoable> {
  editing.saving = true;
  try {
    return await commands.editSeriesDetailsUndoable(id, request);
  } finally {
    editing.saving = false;
  }
}
