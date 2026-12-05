<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { onDestroy } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import {
    backupCommands,
    type ChosenLibraryBackup,
  } from "./backup-commands.ts";
  import { backupOperation } from "./backup-operation.svelte.ts";

  let {
    fresh = false,
    onRelink,
    onRestored,
  }: {
    fresh?: boolean;
    onRelink: () => void;
    onRestored: () => void;
  } = $props();

  const screenshot = getScreenshotMode();
  let chosen: ChosenLibraryBackup | null = $state(null);
  let feedback: (() => string) | undefined = $state();
  let failed = $state(false);
  let restored = $state(false);
  let closed = false;
  let selection = 0;
  let chooseButton: HTMLButtonElement | null = $state(null);

  function isCurrent(revision: number): boolean {
    return !closed && !screenshot.isOn && revision === selection;
  }

  async function run(
    action: (revision: number) => Promise<boolean>,
    failure: () => string,
  ): Promise<void> {
    if (backupOperation.busy || screenshot.isOn || closed) return;
    backupOperation.busy = true;
    feedback = undefined;
    failed = false;
    const revision = selection;
    try {
      const succeeded = await action(revision).catch(() => false);
      if (succeeded === false && isCurrent(revision)) {
        feedback = failure;
        failed = true;
      }
    } finally {
      backupOperation.busy = false;
    }
  }

  async function discard(ticket: string): Promise<void> {
    await backupCommands
      .discardLibraryBackupRestore(ticket)
      .catch(() => undefined);
  }

  function cancel(): void {
    const ticket = chosen?.ticket;
    chosen = null;
    selection += 1;
    if (ticket !== undefined) {
      void discard(ticket);
    }
  }

  function exportBackup(): void {
    void run(async (revision) => {
      const result = await backupCommands.exportLibraryBackup();
      if (result.status === "error") return false;
      if (result.data && isCurrent(revision))
        feedback = m.library_backup_exported;
      return true;
    }, m.library_backup_export_failed);
  }

  function chooseBackup(): void {
    void run(async (revision) => {
      const result = await backupCommands.chooseLibraryBackup();
      if (result.status === "error") return false;
      if (result.data === null) return true;
      if (isCurrent(revision)) {
        chosen = result.data;
      } else {
        await discard(result.data.ticket);
      }
      return true;
    }, m.library_backup_choose_failed);
  }

  function restoreBackup(): void {
    const ticket = chosen?.ticket;
    if (ticket === undefined) return;
    void run(async (revision) => {
      chosen = null;
      const result = await backupCommands.confirmLibraryBackupRestore(ticket);
      if (result.status === "error") {
        await discard(ticket);
        return false;
      }
      onRestored();
      if (isCurrent(revision)) {
        restored = true;
        feedback = m.library_backup_restored;
      }
      return true;
    }, m.library_backup_restore_failed);
  }

  function returnFocus(event: Event): void {
    event.preventDefault();
    chooseButton?.focus();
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
    <p class="text-body">{m.library_backup_scope()}</p>
    <p class="text-body text-muted">{m.library_backup_exclusions()}</p>
    {#if failed}
      <p role="alert" class="text-body">{feedback?.()}</p>
    {:else}
      <p role="status" class="text-body">
        {#if backupOperation.busy}{m.library_backup_working()}{:else}{feedback?.()}{/if}
      </p>
    {/if}
    <div class="flex flex-wrap gap-sm">
      {#if !fresh}
        <Button
          type="button"
          variant="primary"
          aria-disabled={backupOperation.busy}
          onclick={exportBackup}
        >
          {m.library_backup_export()}
        </Button>
      {/if}
      {#if !fresh || !restored}
        <Button
          bind:ref={chooseButton}
          type="button"
          variant={fresh ? "primary" : "outline"}
          aria-disabled={backupOperation.busy}
          onclick={chooseBackup}
        >
          {m.library_backup_choose()}
        </Button>
      {/if}
      {#if restored}
        <Button
          type="button"
          variant={fresh ? "primary" : "outline"}
          onclick={onRelink}
        >
          {m.library_backup_relink()}
        </Button>
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  isOpen={chosen !== null && !screenshot.isOn}
  icon={TriangleAlert}
  title={m.library_backup_confirm_title()}
  confirmLabel={m.library_backup_confirm()}
  cancelLabel={m.library_cancel()}
  onConfirm={restoreBackup}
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
