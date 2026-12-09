<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";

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
    control = "input",
  }: {
    label?: string;
    value?: string;
    placeholder?: string;
    isInvalid?: boolean;
    control?: "input" | "oneLineArea" | "tallArea";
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
    restsAtTop={control === "tallArea"}
  >
    {#if control === "input"}
      <Input
        id="field"
        {value}
        {placeholder}
        aria-invalid={isInvalid}
        oninput={typed}
        class={OUTLINED_FIELD_CONTROL}
      />
    {:else}
      <Textarea
        id="field"
        rows={control === "tallArea" ? 3 : 1}
        {value}
        {placeholder}
        oninput={typed}
        class={[
          OUTLINED_FIELD_MULTILINE_CONTROL,
          control === "tallArea" && "py-lg min-block-android-summary-field",
        ]}
      />
    {/if}
  </OutlinedField>
</div>
