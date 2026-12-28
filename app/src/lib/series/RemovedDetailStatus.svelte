<script lang="ts">
  import { NOTICE_WINDOW_MS } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { RemovedDetail } from "./removed-detail.ts";

  let {
    removed,
    onSaid,
  }: { removed: RemovedDetail | undefined; onSaid: () => void } = $props();

  $effect(() => {
    if (removed === undefined) {
      return undefined;
    }
    const lapse = setTimeout(onSaid, NOTICE_WINDOW_MS);
    return () => {
      clearTimeout(lapse);
    };
  });
</script>

<div role="status" class="absolute">
  {#key removed}
    {#if removed !== undefined}
      <p class="sr-only">{m.edit_details_removed({ name: removed.name })}</p>
    {/if}
  {/key}
</div>
