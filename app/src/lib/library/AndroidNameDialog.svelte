<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    alertLook,
    ANDROID_PHONE_DIALOG_FIELD,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import { m } from "#lib/paraglide/messages.js";

  import InlineProblem from "./InlineProblem.svelte";

  let {
    title,
    label,
    fieldId,
    typed = $bindable(),
    problem,
    confirmLabel,
    onConfirm,
    onCancel,
  }: {
    title: string;
    label: string;
    fieldId: string;
    typed: string;
    problem?: string | undefined;
    confirmLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
  } = $props();

  const look = alertLook("android");
</script>

<DialogTitle class={look.title}>{title}</DialogTitle>
<div class="flex flex-col {look.body} overflow-auto min-block-none">
  <div class="flex flex-col gap-sm pbs-sm">
    <OutlinedField
      {label}
      labelFor={fieldId}
      labelClass="bg-dialog"
      class={ANDROID_PHONE_DIALOG_FIELD}
      isEmpty={typed === ""}
    >
      <Input
        id={fieldId}
        value={typed}
        oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
          typed = event.currentTarget.value;
        }}
        onkeydown={(event: KeyboardEvent) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onConfirm();
          }
        }}
        class={OUTLINED_FIELD_CONTROL}
      />
    </OutlinedField>
    {#if problem !== undefined}
      <InlineProblem message={problem} />
    {/if}
  </div>
  <div class={look.actions} {@attach marksActionRow}>
    <Button
      type="button"
      {...look.buttons.cancel}
      class={look.cancel}
      onclick={onCancel}
    >
      {m.library_cancel()}
    </Button>
    <Button
      type="button"
      {...look.buttons.confirm}
      class={look.confirm}
      onclick={onConfirm}
    >
      {confirmLabel}
    </Button>
  </div>
</div>
