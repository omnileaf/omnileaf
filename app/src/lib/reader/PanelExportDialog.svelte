<script lang="ts">
  import { Channel } from "@tauri-apps/api/core";
  import { Dialog } from "bits-ui";
  import { onDestroy, tick, untrack } from "svelte";

  import { assertNever } from "#lib/assert-never.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { CONTENT_DIALOG_PANEL } from "#lib/components/ui/dialog/alert-look.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import {
    commands,
    type PanelExportOutcome,
    type PanelPreview,
  } from "#lib/ipc/bindings.ts";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { Size } from "./page-fit.ts";
  import PanelCropEditor from "./PanelCropEditor.svelte";
  import {
    cropArea,
    type CropPage,
    type Selection,
  } from "./panel-selection.ts";

  type Delivery = "save" | "share";

  interface Shown {
    readonly token: string;
    readonly picture: string;
  }

  type Stage =
    | { readonly kind: "editing"; readonly isPreparing: boolean }
    | {
        readonly kind: "review";
        readonly shown: Shown;
        readonly delivering: Delivery | undefined;
      };

  let {
    isOpen,
    pages,
    generation,
    current,
    canSave,
    canShare,
    onClose,
    onClosed,
    onSaved,
    onOldFileGone,
    onReturnFocus,
  }: {
    isOpen: boolean;
    pages: readonly CropPage[];
    generation: number;
    current: number;
    canSave: boolean;
    canShare: boolean;
    onClose: () => void;
    onClosed: () => void;
    onSaved: () => void;
    onOldFileGone: () => void;
    onReturnFocus: () => void;
  } = $props();

  /** Longer than Android takes to lock the app once it is back in front, which closes the dialog under the lock. */
  const SEEN_AFTER_MS = 1000;
  const EDITING: Stage = { kind: "editing", isPreparing: false };
  const DELIVERIES = {
    save: {
      deliver: leavingTheApp((token: string, onWriting: () => void) =>
        commands.savePanelExport(token, new Channel(onWriting)),
      ),
      failed: m.reader_crop_save_failed,
    },
    share: {
      deliver: leavingTheApp(commands.sharePanelExport),
      failed: m.reader_crop_share_failed,
    },
  };

  let chosen = $state(untrack(() => current));
  const page = $derived(
    pages.find(({ index }) => index === chosen) ?? pages[0],
  );
  let size: Size | undefined = $state();
  let selection: Selection | undefined = $state();
  let stage = $state.raw<Stage>(EDITING);
  let message = $state("");
  let heading: HTMLHeadingElement | null = $state(null);
  /** Counts what was asked for, so an answer to something the reader has since cancelled is told apart. */
  let asked = 0;
  /** Held until the dialog is gone, since a modal dialog keeps a screen reader from hearing a notice behind it. */
  let hasSavedToTell = false;
  /** Whether the reader has yet to see that the file they were replacing is gone, so it is said again once the dialog is. */
  let owesOldFileGone = false;
  let isPageVisible = $state(document.visibilityState === "visible");
  /** Whether a save has gone past the picker, where taking its picture back could cost the file it replaces. */
  let isWriting = false;
  let isGone = false;
  const isBusy = $derived(
    stage.kind === "editing"
      ? stage.isPreparing
      : stage.delivering !== undefined,
  );

  $effect(() => guardLeaving(() => isOpen && stage.kind === "review"));

  onDestroy(() => {
    isGone = true;
    turnTo(EDITING);
    tellWhatIsOwed();
  });

  $effect(() => {
    const saysOldFileGone = message === m.reader_crop_old_file_gone();
    if (!saysOldFileGone || !isPageVisible || !isOpen) {
      return;
    }
    const seen = setTimeout(() => {
      owesOldFileGone = false;
    }, SEEN_AFTER_MS);
    return () => {
      clearTimeout(seen);
    };
  });

  function tellWhatIsOwed(): void {
    if (hasSavedToTell) {
      hasSavedToTell = false;
      onSaved();
    }
    if (owesOldFileGone) {
      owesOldFileGone = false;
      onOldFileGone();
    }
  }

  function sayOldFileGone(): void {
    owesOldFileGone = true;
    message = m.reader_crop_old_file_gone();
  }

  function clearMessage(): void {
    message = owesOldFileGone ? m.reader_crop_old_file_gone() : "";
  }

  function forget(token: string): void {
    void commands.discardPanelExport(token).catch(() => undefined);
  }

  function shownIn(shownStage: Stage): Shown | undefined {
    return shownStage.kind === "editing" ? undefined : shownStage.shown;
  }

  /** Leaves the stage before, whose picture the app's core drops as well unless the next stage keeps it. */
  function turnTo(next: Stage): void {
    const before = shownIn(stage);
    stage = next;
    if (before !== undefined && before !== shownIn(next)) {
      forget(before.token);
    }
  }

  async function focusHeading(): Promise<void> {
    await tick();
    heading?.focus({ preventScroll: true });
  }

  function edit(reason?: string): void {
    asked += 1;
    turnTo(EDITING);
    clearMessage();
    if (reason !== undefined) {
      message = reason;
    }
    void focusHeading();
  }

  function choose(index: number): void {
    if (index === page?.index) {
      return;
    }
    chosen = index;
    size = undefined;
    selection = undefined;
    clearMessage();
  }

  function refusal(preview: Exclude<PanelPreview, { kind: "ready" }>): string {
    switch (preview.kind) {
      case "tooLarge":
        return m.reader_crop_too_large();
      case "unsupported":
        return m.reader_crop_unsupported();
      case "expired":
        return m.reader_crop_preview_failed();
      default:
        return assertNever(preview);
    }
  }

  async function review(): Promise<void> {
    if (
      page === undefined ||
      selection === undefined ||
      size === undefined ||
      isBusy
    ) {
      return;
    }
    const ask = ++asked;
    turnTo({ kind: "editing", isPreparing: true });
    clearMessage();
    const answer = await commands
      .previewPanelExport({
        path: page.path,
        generation,
        ...cropArea(selection, size, page.rotation),
      })
      .catch(() => undefined);
    const preview = answer?.status === "ok" ? answer.data : undefined;
    if (ask !== asked || !isOpen) {
      if (preview?.kind === "ready") {
        forget(preview.token);
      }
      return;
    }
    if (preview?.kind === "ready") {
      const { token, pngBase64 } = preview;
      turnTo({
        kind: "review",
        shown: { token, picture: `data:image/png;base64,${pngBase64}` },
        delivering: undefined,
      });
      void focusHeading();
      return;
    }
    turnTo(EDITING);
    message =
      preview === undefined ? m.reader_crop_preview_failed() : refusal(preview);
  }

  async function deliver(delivery: Delivery): Promise<void> {
    if (stage.kind !== "review" || isBusy) {
      return;
    }
    const { shown } = stage;
    const ask = ++asked;
    turnTo({ kind: "review", shown, delivering: delivery });
    owesOldFileGone = false;
    message = "";
    const answer = await DELIVERIES[delivery]
      .deliver(shown.token, () => {
        isWriting = ask === asked && isBusy;
      })
      .catch(() => undefined);
    const outcome = answer?.status === "ok" ? answer.data : "failed";
    isWriting = false;
    if (isGone) {
      if (outcome === "saved") {
        onSaved();
      } else if (outcome === "oldFileGone") {
        onOldFileGone();
      }
      return;
    }
    if (ask !== asked) {
      if (outcome === "saved") {
        message = m.reader_crop_saved();
      } else if (outcome === "oldFileGone") {
        sayOldFileGone();
      }
      return;
    }
    settle(outcome, { shown, delivery });
  }

  function keepReviewing(shown: Shown, reason: string): void {
    turnTo({ kind: "review", shown, delivering: undefined });
    message = reason;
  }

  function settle(
    outcome: PanelExportOutcome,
    { shown, delivery }: { shown: Shown; delivery: Delivery },
  ): void {
    switch (outcome) {
      case "saved":
        hasSavedToTell = true;
        close();
        return;
      case "shared":
      case "cancelled":
        edit();
        return;
      case "expired":
        edit(m.reader_crop_expired());
        return;
      case "placeRefused":
        keepReviewing(shown, m.save_place_refused());
        return;
      case "busy":
        keepReviewing(shown, m.reader_crop_busy());
        return;
      case "tooManyShares":
        keepReviewing(shown, m.reader_crop_too_many_shares());
        return;
      case "oldFileGone":
        turnTo({ kind: "review", shown, delivering: undefined });
        sayOldFileGone();
        return;
      case "failed":
      case "unavailable":
        keepReviewing(shown, DELIVERIES[delivery].failed());
        return;
      default:
        assertNever(outcome);
    }
  }

  function close(): void {
    asked += 1;
    const shown = shownIn(stage);
    if (shown !== undefined) {
      forget(shown.token);
    }
    onClose();
  }

  /** Backing out of a review returns to the crop, and out of the crop to the reader, but not out of a save being written. */
  export function goBack(): void {
    if (isWriting) {
      return;
    }
    if (stage.kind === "review") {
      edit();
    } else {
      close();
    }
  }
</script>

<svelte:document
  onvisibilitychange={() => {
    isPageVisible = document.visibilityState === "visible";
  }}
/>

<Dialog.Root
  bind:open={
    () => isOpen,
    (open) => {
      if (!open) {
        goBack();
      }
    }
  }
  onOpenChangeComplete={(open) => {
    if (!open) {
      tellWhatIsOwed();
      onClosed();
    }
  }}
>
  <DialogContent
    data-report-capture-refuses="editing"
    class={[CONTENT_DIALOG_PANEL, "overflow-y-auto"]}
    onOpenAutoFocus={(event: Event) => {
      event.preventDefault();
      void focusHeading();
    }}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus();
    }}
  >
    <DialogTitle
      bind:ref={heading}
      tabindex={-1}
      class="text-dialog-title font-bold"
    >
      {stage.kind === "editing"
        ? m.reader_save_panel()
        : m.reader_review_crop()}
    </DialogTitle>
    {#if stage.kind === "editing" && pages.length > 1}
      <div class="flex flex-wrap gap-sm">
        {#each pages as option (option.path)}
          <Button
            look="confirm-cancel"
            type="button"
            aria-pressed={option.index === page?.index}
            disabled={isBusy}
            onclick={() => {
              choose(option.index);
            }}
          >
            {m.reader_page({ page: option.index + 1 })}
          </Button>
        {/each}
      </div>
    {/if}
    <div
      class="grid flex-none place-items-center overflow-hidden block-reader-crop"
    >
      {#if stage.kind !== "editing"}
        <img
          src={stage.shown.picture}
          alt={m.reader_crop_preview_alt()}
          class="object-contain max-block-full max-inline-full"
        />
      {:else if page !== undefined}
        {#key page.path}
          <PanelCropEditor
            {page}
            bind:size
            bind:selection
            onUnavailable={() => {
              size = undefined;
              message = m.reader_crop_unavailable();
            }}
          />
        {/key}
      {/if}
    </div>
    <div class="flex-none text-small text-muted min-block-touch-target">
      {#if stage.kind === "editing" && message === ""}
        <p>{m.reader_crop_instructions()}</p>
      {/if}
      <p role="status">{message}</p>
    </div>
    <div
      {@attach marksActionRow}
      class="flex flex-none flex-wrap justify-end gap-sm"
    >
      {#if stage.kind === "editing"}
        <Button type="button" look="confirm-cancel" onclick={close}>
          {m.library_cancel()}
        </Button>
        <Button
          type="button"
          look="dialog-primary"
          disabled={selection === undefined || size === undefined || isBusy}
          onclick={() => {
            void review();
          }}
        >
          {m.reader_review_crop()}
        </Button>
      {:else}
        <Button
          type="button"
          look="confirm-cancel"
          disabled={isBusy}
          onclick={() => {
            edit();
          }}
        >
          {m.reader_crop_edit()}
        </Button>
        {#if canShare}
          <Button
            type="button"
            look="confirm-cancel"
            disabled={isBusy}
            onclick={() => {
              void deliver("share");
            }}
          >
            {m.reader_crop_share()}
          </Button>
        {/if}
        {#if canSave}
          <Button
            type="button"
            look="dialog-primary"
            disabled={isBusy}
            onclick={() => {
              void deliver("save");
            }}
          >
            {m.reader_crop_save()}
          </Button>
        {/if}
      {/if}
    </div>
  </DialogContent>
</Dialog.Root>
