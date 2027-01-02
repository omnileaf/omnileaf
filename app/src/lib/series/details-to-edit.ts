import { CircleCheck } from "@lucide/svelte";

import {
  type CoverRefusal,
  coverRefusalOf,
} from "#lib/change-cover/cover-refusal.ts";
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
  isSameCover,
} from "./detail-edits.ts";
import type { SeriesId } from "./series-id.ts";

export interface DetailsBeingEdited {
  readonly details: SeriesDetails;
  readonly countsAgeRatings: boolean;
  /** As the details were read, but for the cover, which is the one the library took last. */
  opened: DetailDraft;
  readonly editor: DetailSubmission["editor"];
  draft: DetailDraft;
  saving: boolean;
  submission?: {
    /** Absent once Undo took the save back, so that the same edits are saved anew and not taken for a repeat. */
    readonly fingerprint: string | undefined;
    readonly request: DetailSubmission;
  };
}

export type DetailsSaved =
  | { readonly kind: "failed"; readonly said: string | undefined }
  /** Nothing was kept, as the cover placed can't be. */
  | { readonly kind: "coverRefused"; readonly refusal: CoverRefusal }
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
    const code = isCoreFailure(saved.error) ? saved.error.code : undefined;
    const refusal = code && coverRefusalOf(code);
    if (refusal !== undefined) {
      return { kind: "coverRefused", refusal };
    }
    return {
      kind: "failed",
      said: failureTitleOf(
        saved.error,
        code === "bookNotConnected"
          ? m.reader_not_connected()
          : m.edit_details_save_failed(),
      ),
    };
  }
  const takeBack = startFromKeptCover(editing, draft.cover);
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
      takeBack();
      sendAnew(editing);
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

/** Whether the series is shown by a chosen cover while the draft leaves it as it is. */
export function startsFromChosenCover({
  details,
  opened,
}: DetailsBeingEdited): boolean {
  return opened.cover === undefined
    ? details.hasChosenCover === true
    : opened.cover !== "original";
}

/** Has the edits go on from a cover the library took, and answers how to go on from the one before it again. */
function startFromKeptCover(
  editing: DetailsBeingEdited,
  kept: DetailDraft["cover"],
): () => void {
  if (kept === undefined) {
    return () => undefined;
  }
  const before = editing.opened.cover;
  if (editing.draft.cover === undefined) {
    const cover = startsFromChosenCover(editing) ? kept : "original";
    editing.draft = { ...editing.draft, cover };
  }
  editing.opened = { ...editing.opened, cover: kept };
  return () => {
    if (isSameCover(editing.opened.cover, kept)) {
      editing.opened = { ...editing.opened, cover: before };
    }
  };
}

function sendAnew(editing: DetailsBeingEdited): void {
  if (editing.submission !== undefined) {
    editing.submission = { ...editing.submission, fingerprint: undefined };
  }
}

function coverToSend({
  opened,
  draft: { cover },
}: DetailsBeingEdited): CoverChoice | null {
  if (cover === undefined || isSameCover(cover, opened.cover)) {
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
