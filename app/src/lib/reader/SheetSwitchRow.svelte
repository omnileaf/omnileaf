<script lang="ts">
  import { Switch } from "#lib/components/ui/switch/index.ts";

  import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";
  import { marksThreeLines } from "./three-line-row.ts";

  let {
    label,
    line,
    isOn,
    disabled = false,
    look,
    onToggle,
  }: {
    label: string;
    line?: string | undefined;
    isOn: boolean;
    disabled?: boolean;
    look: SheetSwitchRowLook;
    onToggle: (isOn: boolean) => void;
  } = $props();

  const id = $props.id();
  const hasLine = $derived(line !== undefined);
</script>

<Switch
  {@attach hasLine && look.alignsThreeLines ? marksThreeLines : undefined}
  bind:checked={() => isOn, onToggle}
  {disabled}
  aria-labelledby="{id}-label"
  aria-describedby={hasLine ? `${id}-line` : undefined}
  class={[look.row, hasLine && look.rowWithLine, disabled && look.disabledRow]}
>
  <span class={[look.words, disabled && look.disabledWords]}>
    <span id="{id}-label" class={look.label}>{label}</span>
    {#if hasLine}
      <span id="{id}-line" class={look.line}>{line}</span>
    {/if}
  </span>
</Switch>
