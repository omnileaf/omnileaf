<script lang="ts">
  import { OutlinedSelect } from "./index.ts";

  let {
    onChoose = () => undefined,
    onChoiceSettled = () => undefined,
  }: {
    onChoose?: (value: string) => void;
    onChoiceSettled?: () => void;
  } = $props();
</script>

<div class="bg-background p-lg">
  <OutlinedSelect
    label="Reading mode"
    choices={[
      { value: "paged", label: "Paged" },
      { value: "longStrip", label: "Long strip" },
    ]}
    value="paged"
    {onChoose}
    {onChoiceSettled}
  />
</div>
