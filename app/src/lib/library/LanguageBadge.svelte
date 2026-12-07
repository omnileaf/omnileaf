<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import { languageNameOf } from "./language-name.ts";

  let { language, class: className }: { language: string; class?: ClassValue } =
    $props();
</script>

<span
  role="img"
  aria-label={languageNameOf(language)}
  class={cn(
    "rounded-badge bg-card px-badge-inline py-badge-block text-badge font-semibold text-foreground uppercase",
    className,
  )}
>
  {language}
</span>
