<script lang="ts">
  import { Switch } from "#lib/components/ui/switch/index.ts";

  import { SHEET_ROW_NOTE } from "./sheet-row-look.ts";
  import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";

  let {
    label,
    line,
    note,
    isOn,
    disabled = false,
    look,
    onToggle,
  }: {
    label: string;
    line?: string | undefined;
    note?: string | undefined;
    isOn: boolean;
    disabled?: boolean;
    look: SheetSwitchRowLook;
    onToggle: (isOn: boolean) => void;
  } = $props();

  const id = $props.id();
  const lineId = `${id}-line`;
  const hasLine = $derived(line !== undefined || note !== undefined);
</script>

<Switch
  bind:checked={() => isOn, onToggle}
  {disabled}
  aria-label={label}
  aria-describedby={hasLine ? lineId : undefined}
  class={[look.row, disabled && look.disabledRow]}
>
  <span class={[look.words, disabled && look.disabledWords]}>
    <span class={look.label}>{label}</span>
    {#if line !== undefined}
      <span id={lineId} class={look.line}>{line}</span>
    {/if}
  </span>
</Switch>
{#if note !== undefined}
  <p id={lineId} class={SHEET_ROW_NOTE}>{note}</p>
{/if}
