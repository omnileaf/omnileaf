<script lang="ts">
  import { cn } from "#lib/components/cn.ts";

  import OutlinedField from "./outlined-field.svelte";
  import {
    OUTLINED_FIELD_CONTROL,
    OUTLINED_FIELD_MULTILINE_CONTROL,
  } from "./looks.ts";

  let {
    label = "Title",
    value = "Harbour",
    placeholder,
    isInvalid = false,
    isTall = false,
  }: {
    label?: string;
    value?: string;
    placeholder?: string;
    isInvalid?: boolean;
    isTall?: boolean;
  } = $props();

  function typed(
    event: Event & { currentTarget: HTMLInputElement | HTMLTextAreaElement },
  ): void {
    value = event.currentTarget.value;
  }
</script>

<div class="bg-background p-lg">
  <OutlinedField
    {label}
    labelFor="field"
    {isInvalid}
    isEmpty={value === ""}
    restsAtTop={isTall}
  >
    {#if isTall}
      <textarea
        id="field"
        rows={3}
        {value}
        {placeholder}
        oninput={typed}
        class={cn(
          OUTLINED_FIELD_MULTILINE_CONTROL,
          "py-lg min-block-android-summary-field",
        )}></textarea>
    {:else}
      <input
        id="field"
        {value}
        {placeholder}
        aria-invalid={isInvalid}
        oninput={typed}
        class={OUTLINED_FIELD_CONTROL}
      />
    {/if}
  </OutlinedField>
</div>
