<script lang="ts">
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ANDROID_DIALOG_TITLE,
    STACKS_CONFIRM_ON_TOP,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { LongJob } from "./long-job.ts";
  import LongJobProgress from "./LongJobProgress.svelte";
  import type { SaveCopy } from "./save-copy.svelte.ts";

  let { copy, job }: { copy: SaveCopy; job?: LongJob | undefined } = $props();

  const FIELD_PROBLEM =
    "px-lg pbs-xs text-native-group-footer/native-group-footer tracking-native-group-footer text-danger empty:hidden";
  const fieldId = $props.id();
  const confirmId = `${fieldId}-confirm`;
  const tooLongId = `${fieldId}-too-long`;
  const mismatchId = `${fieldId}-mismatch`;
  const noteId = `${fieldId}-note`;

  let showsPassword = $state(false);

  $effect(() => guardLeaving(() => copy.isOpen && copy.isSaving));

  $effect(() => {
    if (!copy.isOpen) {
      showsPassword = false;
    }
  });

  function typePassword(
    event: Event & { currentTarget: HTMLInputElement },
  ): void {
    copy.type(event.currentTarget.value);
  }

  function saveOnEnter(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      void copy.saveCopy();
    }
  }
</script>

{#snippet problemMark()}
  <span aria-hidden="true" class="flex shrink-0 items-center pe-md text-danger">
    <Icon name="circle-alert" />
  </span>
{/snippet}

<Dialog.Root
  bind:open={
    () => copy.isOpen,
    (open: boolean) => {
      if (!open) {
        copy.close();
      }
    }
  }
>
  <ModalContent
    wideClass="inset-none m-auto flex flex-col gap-lg overflow-y-auto rounded-panel bg-dialog p-xl text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
    phoneClass="gap-lg px-lg pbs-sheet-gap pbe-native-sheet-foot-bottom"
    onDismiss={() => {
      copy.close();
    }}
  >
    {#snippet children(view)}
      <DialogTitle
        class={view === "wide"
          ? ANDROID_DIALOG_TITLE
          : "text-heading font-regular tracking-native-bar-title"}
      >
        {m.backups_copy_title()}
      </DialogTitle>
      <div class="flex flex-col gap-lg pbs-sm">
        <div class="flex flex-col">
          <OutlinedField
            label={m.backups_copy_password()}
            labelFor={fieldId}
            labelClass="bg-native-sheet medium:bg-dialog"
            isInvalid={copy.isTooLong}
            isEmpty={copy.password === ""}
          >
            {#if showsPassword}
              <Input
                type="text"
                id={fieldId}
                autocomplete="new-password"
                value={copy.password}
                aria-invalid={copy.isTooLong}
                aria-describedby={copy.isTooLong ? tooLongId : undefined}
                oninput={typePassword}
                onkeydown={saveOnEnter}
                class={OUTLINED_FIELD_CONTROL}
              />
            {:else}
              <Input
                type="password"
                id={fieldId}
                autocomplete="new-password"
                value={copy.password}
                aria-invalid={copy.isTooLong}
                aria-describedby={copy.isTooLong ? tooLongId : undefined}
                oninput={typePassword}
                onkeydown={saveOnEnter}
                class={OUTLINED_FIELD_CONTROL}
              />
            {/if}
            {#snippet trailing()}
              <Button
                type="button"
                variant="plain"
                iconOnly
                label={m.backups_show_password()}
                aria-pressed={showsPassword}
                class="m-xs shrink-0 self-center"
                onclick={() => {
                  showsPassword = !showsPassword;
                }}
              >
                <Icon name={showsPassword ? "eye-off" : "eye"} />
              </Button>
            {/snippet}
          </OutlinedField>
          {#if copy.isTooLong}
            <p id={tooLongId} class={FIELD_PROBLEM}>
              {m.backups_password_too_long()}
            </p>
          {/if}
        </div>
        {#if copy.asksToConfirm}
          <div class="flex flex-col gap-sm">
            <div class="flex flex-col">
              <OutlinedField
                label={m.backups_copy_confirm()}
                labelFor={confirmId}
                labelClass="bg-native-sheet medium:bg-dialog"
                isInvalid={copy.isMismatched}
                isEmpty={copy.confirmation === ""}
                {...copy.isMismatched ? { trailing: problemMark } : {}}
              >
                <Input
                  id={confirmId}
                  type="password"
                  autocomplete="new-password"
                  value={copy.confirmation}
                  aria-invalid={copy.isMismatched}
                  aria-describedby={copy.isMismatched
                    ? `${mismatchId} ${noteId}`
                    : noteId}
                  oninput={(
                    event: Event & {
                      currentTarget: HTMLInputElement;
                    },
                  ) => {
                    copy.confirmation = event.currentTarget.value;
                  }}
                  onkeydown={saveOnEnter}
                  class={OUTLINED_FIELD_CONTROL}
                />
              </OutlinedField>
              <p id={mismatchId} aria-live="polite" class={FIELD_PROBLEM}>
                {#if copy.isMismatched}
                  {m.backups_copy_mismatch()}
                {/if}
              </p>
            </div>
            <p
              id={noteId}
              class="px-lg text-native-group-footer/native-group-footer tracking-native-group-footer text-muted"
            >
              {copy.isOnlySpaces
                ? m.backups_copy_only_spaces()
                : m.backups_copy_note()}
            </p>
          </div>
        {/if}
      </div>
      <LongJobProgress {job} line="none" />
      <div
        class={[
          "flex flex-wrap justify-end gap-sm",
          STACKS_CONFIRM_ON_TOP,
          job === undefined && "pbs-sm",
        ]}
        {@attach marksActionRow}
      >
        <Button
          type="button"
          variant="plain"
          aria-disabled={copy.isSaving || undefined}
          class="aria-disabled:text-native-on-control-disabled"
          onclick={() => {
            copy.close();
          }}
        >
          {m.library_cancel()}
        </Button>
        <Button
          type="button"
          variant="primary"
          aria-disabled={(!copy.isSaving && !copy.canSave) || undefined}
          isBusy={copy.isSaving}
          class="aria-disabled:bg-native-control-disabled aria-disabled:text-native-on-control-disabled"
          onclick={() => {
            void copy.saveCopy();
          }}
        >
          {copy.isSaving ? m.backups_copy_saving() : m.backups_copy_save()}
        </Button>
      </div>
    {/snippet}
  </ModalContent>
</Dialog.Root>
