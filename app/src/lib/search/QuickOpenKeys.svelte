<script lang="ts">
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  const HINTS = [
    { keys: ["↑", "↓"], label: m.quick_open_key_move() },
    { keys: [m.quick_open_tab_key()], label: m.quick_open_key_next_group() },
    { keys: [m.series_enter_key()], label: m.quick_open_key_open() },
    { keys: [m.search_escape_key()], label: m.quick_open_key_close() },
  ] as const;
</script>

<footer
  class="flex shrink-0 flex-wrap items-center gap-x-lg gap-y-xs border-bs border-border px-lg py-sm text-caption text-muted"
>
  {#each HINTS as hint (hint.label)}
    <span class="flex items-center gap-xs">
      {#each hint.keys as key (key)}
        <Kbd>{key}</Kbd>
      {/each}
      <span>{hint.label}</span>
    </span>
  {/each}
</footer>
