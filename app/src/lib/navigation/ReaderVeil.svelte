<script lang="ts">
  import { READER_GROUNDS } from "#lib/reader/page-surface.ts";

  import type { ReaderVeil } from "./reader-veil.svelte";

  let { veil }: { veil: ReaderVeil } = $props();
</script>

{#if veil.ground !== undefined}
  <div
    aria-hidden="true"
    data-reader-veil
    class={[
      "pointer-events-none fixed inset-none z-dialog",
      READER_GROUNDS[veil.ground],
    ]}
    {@attach veil.lifts}
  ></div>
{/if}
