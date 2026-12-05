<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { onDestroy } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { commands, type PendingLibraryBackup } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { WRAPPING_ACTION } from "#lib/page/wrapping-action.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { backupOperation } from "./backup-operation.svelte.ts";
  import {
    chooseFailedNotice,
    exportedNotice,
    exportFailedNotice,
    restoreFailedNotice,
  } from "./backup-notices.ts";

  let {
    fresh = false,
    onRelink,
    onRestored,
  }: {
    fresh?: boolean;
    onRelink: () => void;
    onRestored: () => void;
  } = $props();

  const notices = getNotices();
  const screenshot = getScreenshotMode();
  let chosen: PendingLibraryBackup | null = $state(null);
  let isRestoring = $state(false);
  let closed = false;
  let selection = 0;
  let restoreButton: HTMLButtonElement | null = $state(null);

  const isUnavailable = $derived(backupOperation.busy || screenshot.isOn);

  async function discard(ticket: string): Promise<void> {
    await commands.discardLibraryBackupRestore(ticket).catch(() => undefined);
  }

  function cancel(): void {
    if (isRestoring) return;
    const ticket = chosen?.ticket;
    chosen = null;
    selection += 1;
    if (ticket !== undefined) {
      void discard(ticket);
    }
  }

  async function exportBackup(): Promise<void> {
    if (isUnavailable) return;
    backupOperation.busy = true;
    try {
      const result = await commands.exportLibraryBackup();
      if (result.status === "error") {
        notices.show(exportFailedNotice());
      } else if (result.data) {
        notices.show(exportedNotice());
      }
    } finally {
      backupOperation.busy = false;
    }
  }

  async function chooseBackup(): Promise<void> {
    if (isUnavailable) return;
    backupOperation.busy = true;
    const revision = selection;
    try {
      const result = await commands.chooseLibraryBackup();
      if (result.status === "error") {
        notices.show(chooseFailedNotice(result.error));
      } else if (result.data !== null) {
        if (!closed && !screenshot.isOn && revision === selection) {
          chosen = result.data;
        } else {
          await discard(result.data.ticket);
        }
      }
    } finally {
      backupOperation.busy = false;
    }
  }

  async function restoreBackup(): Promise<void> {
    const ticket = chosen?.ticket;
    if (ticket === undefined || isRestoring) return;
    isRestoring = true;
    backupOperation.busy = true;
    try {
      const result = await commands.confirmLibraryBackupRestore(ticket);
      if (result.status === "error") {
        await discard(ticket);
        notices.show(restoreFailedNotice(result.error));
      } else {
        backupOperation.restored = true;
        onRestored();
      }
    } finally {
      backupOperation.busy = false;
      isRestoring = false;
      chosen = null;
    }
  }

  function relink(): void {
    backupOperation.restored = false;
    onRelink();
  }

  function returnFocus(event: Event): void {
    event.preventDefault();
    restoreButton?.focus();
  }

  $effect(() => {
    if (screenshot.isOn) cancel();
  });

  onDestroy(() => {
    closed = true;
    cancel();
  });
</script>

<div data-library-backup class="flex flex-col gap-md max-inline-prose">
  {#if screenshot.isOn}
    <p class="text-body text-muted">{m.library_backup_screenshot_mode()}</p>
  {:else}
    {#if backupOperation.restored}
      <p class="text-body">{m.library_backup_restored()}</p>
    {:else}
      <p class="text-body">{m.library_backup_scope()}</p>
      <p class="text-body text-muted">{m.library_backup_exclusions()}</p>
    {/if}
    <div class="flex flex-wrap gap-sm">
      {#if backupOperation.restored}
        <Button
          type="button"
          class={WRAPPING_ACTION}
          variant="primary"
          onclick={relink}
        >
          {m.library_backup_relink()}
        </Button>
      {/if}
      {#if !fresh}
        <Button
          type="button"
          class={WRAPPING_ACTION}
          variant={backupOperation.restored ? "outline" : "primary"}
          aria-disabled={isUnavailable}
          onClickPromise={exportBackup}
        >
          {m.library_backup_export()}
        </Button>
      {/if}
      <Button
        bind:ref={restoreButton}
        type="button"
        class={WRAPPING_ACTION}
        variant={fresh && !backupOperation.restored ? "primary" : "outline"}
        aria-disabled={isUnavailable}
        onClickPromise={chooseBackup}
      >
        {m.library_backup_choose()}
      </Button>
    </div>
  {/if}
</div>

<ConfirmDialog
  isOpen={chosen !== null && !screenshot.isOn}
  icon={TriangleAlert}
  title={m.library_backup_confirm_title()}
  confirmLabel={m.library_backup_confirm()}
  cancelLabel={m.library_cancel()}
  isBusy={isRestoring}
  onConfirm={() => {
    void restoreBackup();
  }}
  onCancel={cancel}
  onCloseAutoFocus={returnFocus}
>
  {#if chosen !== null && !screenshot.isOn}
    <ul>
      <li>{m.library_backup_book_count(chosen.preview)}</li>
      <li>{m.library_backup_series_count(chosen.preview)}</li>
      <li>{m.library_backup_bookmark_count(chosen.preview)}</li>
      <li>{m.library_backup_category_count(chosen.preview)}</li>
    </ul>
    <p>{m.library_backup_replace()}</p>
  {/if}
</ConfirmDialog>
