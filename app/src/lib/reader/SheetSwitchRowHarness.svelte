<script lang="ts">
  import { ANDROID_SHEET_SWITCH_ROW } from "./sheet-switch-row-look.ts";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";

  let { line }: { line: string | undefined } = $props();

  let isOn = $state(false);
</script>

<main style="white-space: pre-line; padding-inline: 16px">
  <SheetSwitchRow
    label="A"
    {line}
    {isOn}
    look={ANDROID_SHEET_SWITCH_ROW}
    onToggle={(turnedOn: boolean) => {
      isOn = turnedOn;
    }}
  />
</main>
