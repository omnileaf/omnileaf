<script lang="ts" generics="Value extends string">
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";

  import { SHEET_ROW_LABEL } from "./sheet-row-look.ts";

  let {
    label,
    choices,
    value,
    onChoose,
  }: {
    label: string;
    choices: readonly {
      readonly value: Value;
      readonly label: string;
      readonly disabled: boolean;
    }[];
    value: Value;
    onChoose: (value: Value) => void;
  } = $props();

  const id = $props.id();
  const labels = $derived(
    Object.fromEntries(
      choices.map((choice) => [choice.value, () => choice.label]),
    ) as Record<Value, () => string>,
  );
</script>

<div
  data-slot="setting-row"
  class="flex flex-col gap-sm border-bs border-native-row-rule px-list-row py-md"
>
  <span {id} class={SHEET_ROW_LABEL}>{label}</span>
  <SegmentedControl
    options={choices.map((choice) => choice.value)}
    {labels}
    chosen={value}
    disabledOptions={choices
      .filter((choice) => choice.disabled)
      .map((choice) => choice.value)}
    labelledBy={id}
    isFullWidth
    {onChoose}
  />
</div>
