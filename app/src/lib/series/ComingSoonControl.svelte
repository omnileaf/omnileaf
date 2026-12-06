<script lang="ts">
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    label,
    explanation,
    class: className,
    children,
  }: {
    label: string;
    explanation?: string;
    class: string;
    children: Snippet;
  } = $props();
</script>

<Tooltip
  label={explanation ?? m.reader_coming_soon({ feature: label })}
  openOnClick={explanation !== undefined}
  type="button"
  aria-disabled="true"
  aria-label={label}
  class={cn("text-muted hover:bg-transparent", className)}
>
  {@render children()}
</Tooltip>
