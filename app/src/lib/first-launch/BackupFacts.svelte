<script lang="ts">
  import {
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { m } from "#lib/paraglide/messages.js";

  let { made, holds }: { made: string | undefined; holds: string } = $props();

  const facts = $derived([
    ...(made === undefined ? [] : [{ term: m.backups_made(), detail: made }]),
    { term: m.backups_holds(), detail: holds },
  ]);
</script>

<dl
  class="flex flex-col overflow-hidden rounded-card inset-ring inset-ring-border"
>
  {#each facts as { term, detail } (term)}
    <div
      class="flex flex-col justify-center px-lg py-sm min-block-native-row-two not-first:rule-above"
    >
      <dt class={ROW_TITLE_TYPE}>{term}</dt>
      <dd class={["wrap-anywhere", ROW_SUBTITLE_MUTED_TYPE]}>{detail}</dd>
    </div>
  {/each}
</dl>
