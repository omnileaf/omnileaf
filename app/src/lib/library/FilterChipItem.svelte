<script lang="ts">
  import { X } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    label,
    onRemove,
    chipClass,
    removeClass,
    removeSize,
  }: {
    label: string;
    onRemove: () => void;
    chipClass: string;
    removeClass: string;
    removeSize: number;
  } = $props();

  const removeLabel = $derived(m.library_remove_filter({ filter: label }));
</script>

<Badge look="filter" class={chipClass}>
  {#snippet child({ props })}
    <li {...props}>
      {label}
      <Tooltip
        label={removeLabel}
        type="button"
        aria-label={removeLabel}
        onclick={onRemove}
      >
        {#snippet child({ props: removeProps })}
          <Button
            {...removeProps}
            look="icon"
            class={[removeClass, "touch:touch-target-around"]}
          >
            <X size={removeSize} strokeWidth={2.5} aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip>
    </li>
  {/snippet}
</Badge>
