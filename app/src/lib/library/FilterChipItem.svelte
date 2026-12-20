<script lang="ts">
  import { X } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  let {
    label,
    removeLabel,
    onRemove,
    chipClass,
    removeClass,
    removeSize,
  }: {
    label: string;
    removeLabel: string;
    onRemove: () => void;
    chipClass: string;
    removeClass: string;
    removeSize: number;
  } = $props();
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
          <Button {...removeProps} look="icon" class={removeClass}>
            <X size={removeSize} strokeWidth={2.5} aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip>
    </li>
  {/snippet}
</Badge>
