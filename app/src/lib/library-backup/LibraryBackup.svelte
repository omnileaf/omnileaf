<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { onDestroy, tick } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { commands, type PendingLibraryBackup } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { WRAPPING_ACTION } from "#lib/page/wrapping-action.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import {
    type BackupAction,
    backupOperation,
    forgetRestoredBackup,
    rememberRestoreInFirstLaunch,
    showBackupNotice,
    withdrawBackupNotice,
  } from "./backup-operation.svelte.ts";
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
  const restoredId = $props.id();
  let chosen: PendingLibraryBackup | null = $state(null);
  let closed = false;
  let selection = 0;
  let restoreButton: HTMLButtonElement | null = $state(null);
  let linkButton: HTMLButtonElement | null = $state(null);

  const isUnavailable = $derived(
    backupOperation.running !== undefined || screenshot.isOn,
  );
  const isRestoring = $derived(backupOperation.running === "restore");

  function looksUnavailable(action: BackupAction): boolean {
    return isUnavailable && backupOperation.running !== action;
  }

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

  function begin(action: BackupAction): boolean {
    if (isUnavailable) return false;
    withdrawBackupNotice(notices);
    backupOperation.running = action;
    return true;
  }

  async function exportBackup(): Promise<void> {
    if (!begin("export")) return;
    try {
      const result = await commands.exportLibraryBackup();
      if (result.status === "error") {
        showBackupNotice(notices, exportFailedNotice());
      } else if (result.data) {
        showBackupNotice(notices, exportedNotice());
      }
    } finally {
      backupOperation.running = undefined;
    }
  }

  async function chooseBackup(): Promise<void> {
    if (!begin("choose")) return;
    const revision = selection;
    try {
      const result = await commands.chooseLibraryBackup();
      if (result.status === "error") {
        showBackupNotice(notices, chooseFailedNotice(result.error));
      } else if (result.data !== null) {
        if (!closed && !screenshot.isOn && revision === selection) {
          chosen = result.data;
        } else {
          await discard(result.data.ticket);
        }
      }
    } finally {
      backupOperation.running = undefined;
    }
  }

  async function restoreBackup(): Promise<void> {
    const ticket = chosen?.ticket;
    if (ticket === undefined || isRestoring) return;
    withdrawBackupNotice(notices);
    backupOperation.running = "restore";
    let restored = false;
    try {
      const result = await commands.confirmLibraryBackupRestore(ticket);
      if (result.status === "error") {
        await discard(ticket);
        showBackupNotice(notices, restoreFailedNotice(result.error));
      } else {
        backupOperation.restored = true;
        restored = true;
        if (fresh) rememberRestoreInFirstLaunch();
        onRestored();
      }
    } finally {
      backupOperation.running = undefined;
      chosen = null;
    }
    if (restored && !closed) {
      await tick();
      linkButton?.focus();
    }
  }

  function relink(): void {
    forgetRestoredBackup();
    onRelink();
  }

  function returnFocus(event: Event): void {
    event.preventDefault();
    if (!backupOperation.restored) {
      restoreButton?.focus();
    }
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
      <p id={restoredId} class="text-body">{m.library_backup_restored()}</p>
    {:else}
      <p class="text-body">{m.library_backup_scope()}</p>
      <p class="text-body text-muted">{m.library_backup_exclusions()}</p>
    {/if}
    <div class="grid grid-cols-2 gap-sm">
      {#if backupOperation.restored}
        <Button
          bind:ref={linkButton}
          type="button"
          class={[WRAPPING_ACTION, "col-span-2"]}
          variant="primary"
          aria-describedby={restoredId}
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
          disabled={looksUnavailable("export")}
          aria-disabled={isUnavailable || undefined}
          onClickPromise={exportBackup}
        >
          {m.library_backup_export()}
        </Button>
      {/if}
      <Button
        bind:ref={restoreButton}
        type="button"
        class={[WRAPPING_ACTION, fresh && "col-span-2"]}
        variant={fresh && !backupOperation.restored ? "primary" : "outline"}
        disabled={looksUnavailable("choose")}
        aria-disabled={isUnavailable || undefined}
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
  holdsWhileBusy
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
