<script lang="ts">
  import type { SelectChoice } from "#lib/components/ui/select-menu/index.ts";

  import { OutlinedSelect } from "./index.ts";

  let {
    choices = [
      { value: "paged", label: "Paged" },
      { value: "longStrip", label: "Long strip" },
    ],
    value = "paged",
    menuNote,
    onChoose = () => undefined,
    onChoiceSettled = () => undefined,
  }: {
    choices?: readonly SelectChoice<string>[];
    value?: string;
    menuNote?: string;
    onChoose?: (value: string) => void;
    onChoiceSettled?: () => void;
  } = $props();
</script>

<div class="bg-background p-lg">
  <OutlinedSelect
    label="Reading mode"
    {choices}
    {value}
    {menuNote}
    {onChoose}
    {onChoiceSettled}
  />
</div>
