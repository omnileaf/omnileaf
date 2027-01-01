<script lang="ts">
  import { Pencil } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { onDestroy, type Snippet, untrack } from "svelte";

  import ChangeCover from "#lib/change-cover/ChangeCover.svelte";
  import { focusWayIn } from "#lib/change-cover/return-focus.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import type { Platform, SeriesPerson } from "#lib/ipc/bindings.ts";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import { GROUPED_FOOTNOTE_TYPE } from "#lib/library/group-look.ts";
  import InlineProblem from "#lib/library/InlineProblem.svelte";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import {
    MAY_LAPSE,
    noticeFailure,
    noticeFailureOf,
  } from "#lib/notices/notice-failure.ts";
  import { getNotices, type UndoOffer } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  import { AddingPerson } from "./adding-person.svelte.ts";
  import { AddingTag } from "./adding-tag.svelte.ts";
  import AddPersonDialog from "./AddPersonDialog.svelte";
  import {
    changesBetween,
    type DetailDraft,
    titleOnSave,
  } from "./detail-edits.ts";
  import {
    type DetailsBeingEdited,
    detailsToEdit,
    saveDetails,
  } from "./details-to-edit.ts";
  import DetailUndoToast from "./DetailUndoToast.svelte";
  import {
    editDetailsLook,
    type EditDetailsLook,
    phoneEditDetailsLook,
  } from "./edit-details-look.ts";
  import DiscardDetailsDialog from "./DiscardDetailsDialog.svelte";
  import EditDetailsFields from "./EditDetailsFields.svelte";
  import { EditedCover } from "./edited-cover.svelte.ts";
  import type { EditedSeries } from "./edited-series.ts";
  import type { RemovedDetail } from "./removed-detail.ts";
  import RemovedDetailStatus from "./RemovedDetailStatus.svelte";

  let {
    series,
    usesStandIns,
    platform,
    coverUrl,
    onClose,
    onSaved,
  }: {
    series: EditedSeries | undefined;
    usesStandIns: boolean;
    platform: Platform;
    coverUrl: CoverUrl;
    onClose: () => void;
    onSaved: () => void;
  } = $props();

  const GROUPED = { "data-ground": "grouped" } as const;

  const wideLook = $derived(editDetailsLook(platform));
  const phoneLook = $derived(phoneEditDetailsLook(platform));
  const shown = lastShown(() => series);
  const notices = getNotices();
  const isIos = $derived(platform === "ios");
  const heading: Snippet<[EditDetailsLook]> = head;
  const detailFields: Snippet<[boolean, boolean]> = fields;
  const undoNotice: Snippet<[boolean]> = undoToast;
  const fieldsId = $props.id();
  const adding = new AddingPerson();
  const addingTag = new AddingTag();
  let editing = $state<DetailsBeingEdited | undefined>();
  let isAsking = $state(false);
  let undoOffer = $state<UndoOffer | undefined>();
  let removed = $state.raw<RemovedDetail | undefined>();
  const androidPhone = new AndroidPhoneEitherWay();
  /** As the window was when the details opened, since a tablet's keyboard leaves it as low as a phone's. */
  let offersCover = $state(false);
  const cover = new EditedCover(
    () => (!usesStandIns && offersCover ? series?.changing : undefined),
    () => editing,
    { notices, offerUndo },
  );
  let problem = $state<{ readonly message: string; readonly at: string }>();
  const draftState = $derived(
    editing === undefined ? undefined : JSON.stringify(editing.draft),
  );

  $effect(() => {
    if (problem !== undefined && problem.at !== draftState) {
      problem = undefined;
    }
  });

  onDestroy(() => {
    cover.close();
  });

  function offerUndo(offer: UndoOffer): void {
    undoOffer = offer;
    removed = undefined;
  }

  const changed = $derived(
    editing === undefined ? [] : changesBetween(editing.opened, editing.draft),
  );

  $effect(() => guardLeaving(() => series !== undefined && changed.length > 0));

  $effect(() => {
    const id = usesStandIns ? undefined : series?.id;
    untrack(() => {
      cover.close();
      offersCover = androidPhone.isOn;
      editing = undefined;
      isAsking = false;
      undoOffer = undefined;
      removed = undefined;
      problem = undefined;
      adding.close();
      addingTag.close();
      if (id !== undefined) {
        void load(id);
      }
    });
  });

  async function load(id: EditedSeries["id"]): Promise<void> {
    const read = await detailsToEdit(id);
    if (usesStandIns || series?.id !== id) {
      return;
    }
    if (read.kind === "failed") {
      noticeFailureOf(
        notices,
        read.error,
        m.edit_details_open_failed(),
        MAY_LAPSE,
      );
      onClose();
      return;
    }
    editing = read.editing;
  }

  function leave(): void {
    if (changed.length > 0) {
      isAsking = true;
    } else {
      onClose();
    }
  }

  async function save(): Promise<void> {
    if (series === undefined || editing === undefined) {
      return;
    }
    const { id } = series;
    const sent = editing;
    problem = undefined;
    const saved = await saveDetails(id, sent, notices);
    if (saved.kind === "pictureGone") {
      cover.pictureGone();
    } else if (saved.kind === "pageGone") {
      cover.pageGone();
    } else if (saved.kind === "pageUnsupported") {
      cover.pageUnsupported();
    } else if (saved.kind === "failed") {
      sayFailure(saved.said, sent);
    } else if (sent !== editing) {
      await showSavedDetails(id);
    } else if (saved.kind === "saved") {
      onSaved();
    }
  }

  function sayFailure(
    said: string | undefined,
    sent: DetailsBeingEdited,
  ): void {
    if (said === undefined) {
      return;
    }
    if (sent === editing) {
      problem = { message: said, at: JSON.stringify(sent.draft) };
    } else {
      noticeFailure(notices, said, MAY_LAPSE);
    }
  }

  function isUntouched(shown: DetailsBeingEdited): boolean {
    return changesBetween(shown.opened, shown.draft).length === 0;
  }

  function isEditing(id: EditedSeries["id"]): boolean {
    return series?.id === id;
  }

  async function showSavedDetails(id: EditedSeries["id"]): Promise<void> {
    const shown = editing;
    if (shown === undefined || !isEditing(id) || !isUntouched(shown)) {
      return;
    }
    const read = await detailsToEdit(id);
    if (
      read.kind === "read" &&
      editing === shown &&
      isEditing(id) &&
      isUntouched(shown)
    ) {
      editing = read.editing;
    }
  }

  function discard(): void {
    if (editing !== undefined) {
      editing.draft = editing.opened;
    }
    isAsking = false;
    onClose();
  }
</script>

{#snippet fields(isGrouped: boolean, isWide: boolean)}
  {#if editing !== undefined}
    <EditDetailsFields
      id={fieldsId}
      details={editing.details}
      countsAgeRatings={editing.countsAgeRatings}
      draft={editing.draft}
      cover={cover.isOffered ? cover : undefined}
      {adding}
      {addingTag}
      {isGrouped}
      isSheet={isGrouped}
      isMacos={platform === "macos" && isWide}
      isAndroid={platform === "android"}
      place={isWide ? "dialog" : "sheet"}
      onDraft={(draft: DetailDraft) => {
        if (editing !== undefined) {
          editing.draft = draft;
        }
      }}
      {offerUndo}
      onRemoved={(name: string) => {
        removed = { name };
      }}
    />
  {/if}
{/snippet}

{#snippet introNamingSeries()}
  <span class="sr-only">{shown.current?.title ?? ""}. </span>
  {m.edit_details_intro()}
{/snippet}

{#snippet head(look: EditDetailsLook)}
  <div class={look.header}>
    <div class="flex items-center gap-md">
      {#if look.hasBadge}
        <HeaderBadge icon={Pencil} look="header-accent" />
      {/if}
      <DialogTitle class={look.title}>
        {m.series_edit_details()}
      </DialogTitle>
    </div>
    <Dialog.Description class={look.subtitle}>
      {#if platform === "android"}
        {@render introNamingSeries()}
      {:else}
        {m.edit_details_for({ series: shown.current?.title ?? "" })}
      {/if}
    </Dialog.Description>
  </div>
{/snippet}

{#snippet undoToast(isOverBar: boolean)}
  <DetailUndoToast
    offer={undoOffer}
    {isOverBar}
    onDone={() => {
      undoOffer = undefined;
    }}
  />
{/snippet}

<Dialog.Root
  bind:open={
    () => !usesStandIns && series !== undefined,
    (isOpen: boolean) => {
      if (!isOpen) {
        leave();
      }
    }
  }
>
  <ModalContent
    phoneHeight={isIos ? "large" : "fit"}
    phoneGround={isIos ? "grouped" : "plain"}
    wideClass={wideLook.panel}
    wideOverlayClass={wideLook.overlay}
    phoneClass={isIos ? "" : phoneLook.panel}
    onDismiss={leave}
    {...isIos ? GROUPED : {}}
  >
    {#snippet children(view)}
      {#if !usesStandIns}
        <RemovedDetailStatus
          {removed}
          onSaid={() => {
            removed = undefined;
          }}
        />
        {#if isIos}
          <SheetBar
            title={m.series_edit_details()}
            closeLabel={m.edit_details_close()}
            actionLabel={m.edit_details_save()}
            isActionPrimary
            isActionDisabled={editing === undefined}
            isActionBusy={editing?.saving === true}
            onClose={leave}
            onAction={() => {
              void save();
            }}
          />
          <div
            class="flex-1 overflow-y-auto px-lg pbs-sm pbe-sheet-bottom min-block-none"
          >
            <div class="flex flex-col gap-xl">
              <Dialog.Description class={["ps-lg", GROUPED_FOOTNOTE_TYPE]}>
                {@render introNamingSeries()}
              </Dialog.Description>
              {#if problem !== undefined}
                <InlineProblem message={problem.message} class="ps-lg" />
              {/if}
              {@render detailFields(true, false)}
            </div>
          </div>
          {@render undoNotice(true)}
        {:else}
          {const look = $derived(view === "wide" ? wideLook : phoneLook)}
          {#if !look.hasScrollingHeader}
            {@render heading(look)}
          {/if}
          <div class={look.body}>
            {#if look.hasScrollingHeader}
              {@render heading(look)}
            {/if}
            {#if problem !== undefined}
              <InlineProblem message={problem.message} class="pbe-md" />
            {/if}
            {@render detailFields(false, view === "wide")}
            {@render undoNotice(false)}
          </div>
          <div class={look.actions} {@attach marksActionRow}>
            <Button type="button" {...look.cancel} onclick={leave}>
              {m.library_cancel()}
            </Button>
            <Button
              type="button"
              {...look.save}
              disabled={editing === undefined}
              isBusy={editing?.saving === true}
              onclick={() => {
                void save();
              }}
            >
              {m.edit_details_save()}
            </Button>
          </div>
          {#if isAsking && platform === "macos" && view === "wide"}
            <div
              data-sheet-dim
              aria-hidden="true"
              class="absolute inset-none z-10 rounded-native-sheet bg-native-scrim"
            ></div>
          {/if}
        {/if}
      {/if}
    {/snippet}
  </ModalContent>
</Dialog.Root>
{#if !usesStandIns && editing !== undefined}
  <AddPersonDialog
    {adding}
    people={editing.draft.people}
    onPeople={(people: readonly SeriesPerson[]) => {
      if (editing !== undefined) {
        editing.draft = { ...editing.draft, people };
      }
    }}
  />
{/if}
<ChangeCover
  change={cover.change}
  onReturnFocus={() => {
    focusWayIn('[data-opens="change-cover"]');
  }}
/>
{#if !usesStandIns && shown.current !== undefined}
  <DiscardDetailsDialog
    isOpen={isAsking}
    series={shown.current}
    title={editing === undefined
      ? shown.current.title
      : titleOnSave(editing.details, editing.draft)}
    {changed}
    {coverUrl}
    onDiscard={discard}
    onKeepEditing={() => {
      isAsking = false;
    }}
  />
{/if}
