<script lang="ts">
  import { Dialog } from "bits-ui";
  import { tick } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ACCENT_CONFIRM_FILL,
    alertLook,
    ANDROID_FIELD_DIALOG,
    ANDROID_PHONE_DIALOG_FIELD,
    CONTENT_DIALOG_PANEL,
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
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { PasswordProblem } from "./restore-flow.svelte.ts";

  let {
    isOpen,
    problem,
    isOpening,
    onOpen,
    onType,
    onCancel,
  }: {
    isOpen: boolean;
    problem: PasswordProblem | undefined;
    isOpening: boolean;
    onOpen: (password: string) => void;
    onType: () => void;
    onCancel: () => void;
  } = $props();

  const PROBLEMS = {
    wrong: m.backups_wrong_password,
    tooLong: m.backups_password_too_long,
  } satisfies Record<PasswordProblem, () => string>;
  const look = alertLook(currentPlatform());
  const panel = cn(
    CONTENT_DIALOG_PANEL,
    look.surface,
    ANDROID_FIELD_DIALOG,
    "overflow-y-auto",
  );
  const fieldId = $props.id();
  const problemId = `${fieldId}-problem`;

  let typed = $state("");

  $effect(() => guardLeaving(() => isOpen && isOpening));

  $effect(() => {
    if (!isOpen) {
      typed = "";
    }
  });

  $effect(() => {
    if (problem !== undefined) {
      void tick().then(() => {
        const field = document.getElementById(fieldId);
        if (field instanceof HTMLInputElement) {
          field.focus();
          field.select();
        }
      });
    }
  });

  /** Back, Escape and a tap outside leave the dialog open while a password is tried; its Cancel doesn't. */
  function dismiss(): void {
    if (!isOpening) {
      onCancel();
    }
  }

  function open(): void {
    if (typed !== "" && !isOpening) {
      onOpen(typed);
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
    () => isOpen,
    (open: boolean) => {
      if (!open) {
        dismiss();
      }
    }
  }
>
  <ModalContent
    wideClass={panel}
    phoneLook="dialog"
    phoneClass={panel}
    phoneOverlayClass={look.scrim}
    wideOverlayClass={look.scrim}
    onDismiss={dismiss}
  >
    <DialogTitle
      class={cn(
        "text-dialog-title font-bold max-medium:text-sheet-title",
        look.title,
      )}
    >
      {m.backups_password_title()}
    </DialogTitle>
    <div class={cn("flex flex-col gap-lg", look.body)}>
      <div class="flex flex-col gap-sm android:gap-none">
        <OutlinedField
          label={m.backups_password()}
          labelFor={fieldId}
          labelClass="bg-dialog"
          class={ANDROID_PHONE_DIALOG_FIELD}
          isInvalid={problem !== undefined}
          isEmpty={typed === ""}
          {...problem === undefined ? {} : { trailing: problemMark }}
        >
          <Input
            id={fieldId}
            type="password"
            autocomplete="off"
            value={typed}
            aria-invalid={problem !== undefined}
            aria-describedby={problem === undefined ? undefined : problemId}
            oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
              typed = event.currentTarget.value;
              onType();
            }}
            onkeydown={(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                open();
              }
            }}
            class={OUTLINED_FIELD_CONTROL}
          />
        </OutlinedField>
        <p
          id={problemId}
          aria-live="polite"
          class="text-footnote text-danger empty:hidden android:px-lg android:pbs-xs android:text-native-group-footer/native-group-footer android:tracking-native-group-footer"
        >
          {#if problem !== undefined}
            {PROBLEMS[problem]()}
          {/if}
        </p>
      </div>
      <div
        class={cn("mbs-xs grid grid-cols-2 gap-sm", look.actions)}
        {@attach marksActionRow}
      >
        {#each look.actionOrder as action (action)}
          {#if action === "cancel"}
            <Button
              type="button"
              {...look.buttons.cancel}
              class={look.cancel}
              onclick={onCancel}
            >
              {m.library_cancel()}
            </Button>
          {:else}
            <Button
              type="button"
              {...look.buttons.confirm}
              class={cn(
                ACCENT_CONFIRM_FILL,
                look.confirm,
                "aria-disabled:opacity-60 android:aria-disabled:text-native-on-control-disabled android:aria-disabled:opacity-100",
              )}
              aria-disabled={typed === "" || undefined}
              isBusy={isOpening}
              onclick={open}
            >
              {m.backups_open()}
            </Button>
          {/if}
        {/each}
      </div>
    </div>
  </ModalContent>
</Dialog.Root>
