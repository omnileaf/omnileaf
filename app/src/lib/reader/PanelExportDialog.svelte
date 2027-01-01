<script lang="ts">
  import { Channel } from "@tauri-apps/api/core";
  import { Dialog } from "bits-ui";
  import { type ComponentProps, onDestroy, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { assertNever } from "#lib/assert-never.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    commands,
    type PanelExportOutcome,
    type PanelPreview,
  } from "#lib/ipc/bindings.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";
  import {
    getSnackbarRoom,
    keepsToastsBelowTopBar,
    marksActionRow,
  } from "#lib/notices/toast-room.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import {
    isPhoneOnItsSide,
    keepOwnForm,
    TABLET_QUERY,
  } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import DialogPageBar from "#lib/page/DialogPageBar.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import type { Size } from "./page-fit.ts";
  import PanelCropEditor from "./PanelCropEditor.svelte";
  import { panelExportLook } from "./panel-export-look.ts";
  import {
    cropArea,
    type CropPage,
    type Selection,
  } from "./panel-selection.ts";

  type Delivery = "save" | "share";
  type ButtonStyle = Pick<
    ComponentProps<typeof Button>,
    "look" | "variant" | "size"
  >;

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
      label: m.reader_crop_save,
      pageLabel: m.reader_crop_save_image,
      icon: "download",
    },
    share: {
      deliver: leavingTheApp(commands.sharePanelExport),
      failed: m.reader_crop_share_failed,
      label: m.reader_crop_share,
      pageLabel: m.reader_crop_share_image,
      icon: "share-2",
    },
  } as const;

  const phone = new AndroidPhoneEitherWay();
  keepOwnForm();
  const isTablet = new MediaQuery(TABLET_QUERY);
  const isAndroid = currentPlatform() === "android";
  const isApple = currentPlatform() === "ios";
  const look = $derived(
    panelExportLook({
      isOn: isApple || phone.isOn || (isAndroid && isTablet.current),
      isOnItsSide: isApple ? isPhoneOnItsSide("ios") : phone.isOnItsSide,
      isApple,
    }),
  );
  const snackbarRoom = getSnackbarRoom();
  let actionsHeight = $state(0);
  const pictureClearance = $derived(
    look.isPage && !phone.isOn
      ? Math.max(0, (snackbarRoom?.current ?? 0) - actionsHeight)
      : 0,
  );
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
  const title = $derived(
    stage.kind === "editing" ? m.reader_save_panel() : m.reader_review_crop(),
  );
  const isBusy = $derived(
    stage.kind === "editing"
      ? stage.isPreparing
      : stage.delivering !== undefined,
  );

  $effect(() => guardLeaving(() => isOpen && stage.kind === "review"));
  $effect(() => (isOpen ? takeBackWithinScreen(goBack) : undefined));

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
      case "areaTooLarge":
        return m.reader_crop_area_too_large();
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
    class={look.surface}
    onOpenAutoFocus={(event: Event) => {
      event.preventDefault();
      void focusHeading();
    }}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus();
    }}
  >
    {#if look.isPage}
      <DialogPageBar bind:heading {title} onBack={goBack} class={look.bar} />
      <div class={look.words}>{@render words()}</div>
      {@render pageChoices()}
      {@render picture()}
      <div
        {@attach marksActionRow}
        bind:offsetHeight={actionsHeight}
        class={["flex", look.actions]}
      >
        {#if stage.kind === "editing"}
          {@render reviewButton({ variant: "primary", size: "large" })}
        {:else}
          {#if canSave}
            {@render deliverButton("save", {
              variant: "primary",
              size: "large",
            })}
          {/if}
          {#if canShare}
            {@render deliverButton("share", {
              variant: "plain",
              size: look.shareButton,
            })}
          {/if}
        {/if}
      </div>
    {:else}
      <DialogTitle
        bind:ref={heading}
        tabindex={-1}
        class={["text-dialog-title font-bold", look.bar]}
      >
        {title}
      </DialogTitle>
      {@render pageChoices()}
      {@render picture()}
      <div class={look.words}>
        {@render words()}
      </div>
      <div {@attach marksActionRow} class={["flex", look.actions]}>
        {#if stage.kind === "editing"}
          <Button type="button" look="confirm-cancel" onclick={close}>
            {m.library_cancel()}
          </Button>
          {@render reviewButton({ look: "dialog-primary" })}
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
            {@render deliverButton("share", { look: "confirm-cancel" })}
          {/if}
          {#if canSave}
            {@render deliverButton("save", { look: "dialog-primary" })}
          {/if}
        {/if}
      </div>
    {/if}
  </DialogContent>
</Dialog.Root>

{#snippet words()}
  <div class="text-muted">
    {#if stage.kind === "editing" && message === ""}
      <p>{m.reader_crop_instructions()}</p>
    {/if}
    <p role="status">{message}</p>
  </div>
{/snippet}

{#snippet pageChoices()}
  {#if stage.kind === "editing" && pages.length > 1}
    <div
      {@attach look.isPage && keepsToastsBelowTopBar}
      class={["flex flex-none flex-wrap gap-sm", look.choices]}
    >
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
{/snippet}

{#snippet picture()}
  <div
    class={[
      "grid grid-cols-1 grid-rows-1 place-items-center overflow-hidden",
      look.picture,
      stage.kind === "editing" ? look.measured : look.finished,
    ]}
    style:margin-block-end={pictureClearance > 0
      ? `${String(pictureClearance)}px`
      : undefined}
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
          {look}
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
{/snippet}

{#snippet reviewButton(style: ButtonStyle)}
  <Button
    type="button"
    {...style}
    disabled={selection === undefined || size === undefined}
    {isBusy}
    onclick={() => {
      void review();
    }}
  >
    {m.reader_review_crop()}
  </Button>
{/snippet}

{#snippet deliverButton(delivery: Delivery, style: ButtonStyle)}
  {const isDelivering = $derived(
    stage.kind === "review" && stage.delivering === delivery,
  )}
  <Button
    type="button"
    {...style}
    disabled={isBusy && !isDelivering}
    isBusy={isDelivering}
    onclick={() => {
      void deliver(delivery);
    }}
  >
    {#if look.isPage}
      {#if !isDelivering}
        <Icon name={DELIVERIES[delivery].icon} size={look.iconSize} />
      {/if}
      {DELIVERIES[delivery].pageLabel()}
    {:else}
      {DELIVERIES[delivery].label()}
    {/if}
  </Button>
{/snippet}
