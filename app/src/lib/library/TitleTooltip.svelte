<script lang="ts">
  import type { Snippet } from "svelte";

  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import TriggerProps from "./TriggerProps.svelte";

  const NO_TRIGGER = {};

  let {
    isOn,
    label,
    children,
  }: {
    /** Whether a tooltip can show at all, which may change while the link is focused or pressed and never draws it anew. */
    isOn: boolean;
    label: string | undefined;
    children: Snippet<[Record<string, unknown>]>;
  } = $props();

  let trigger = $state.raw<Record<string, unknown>>(NO_TRIGGER);

  function hand(props: Record<string, unknown>): void {
    trigger = props;
  }
</script>

{#if isOn}
  <Tooltip {label}>
    {#snippet child({ props }: { props: Record<string, unknown> })}
      <TriggerProps {props} onChange={hand} />
    {/snippet}
  </Tooltip>
{/if}
{@render children(isOn ? trigger : NO_TRIGGER)}
