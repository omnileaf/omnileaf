<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { drawnBehindFrame } from "#lib/change-cover/cover-placing.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import ListCover from "#lib/library/ListCover.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import DetailFieldHead from "./DetailFieldHead.svelte";
  import type { EditedCover } from "./edited-cover.svelte.ts";

  let {
    id,
    cover,
    isAndroid,
    class: className,
  }: {
    id: string;
    cover: EditedCover;
    isAndroid: boolean;
    class: string;
  } = $props();

  const PICTURE = "shrink-0 rounded-native-cover inline-detail-cover";
  const preview = $derived(cover.preview);
</script>

<div class={className} role="group" aria-labelledby="{id}-cover">
  <DetailFieldHead
    label={m.edit_details_cover()}
    labelId="{id}-cover"
    isEdited={cover.isEdited}
    {isAndroid}
    useFileLabel={m.edit_details_use_original_cover()}
    onUseFile={() => {
      cover.useOriginal();
    }}
  />
  <div class="flex items-center gap-lg">
    {#if preview.kind === "placed"}
      <span
        data-slot="list-cover"
        dir="ltr"
        class={["relative block aspect-cover overflow-hidden", PICTURE]}
      >
        <img
          src={preview.placed.url}
          alt=""
          draggable="false"
          class="absolute inset-s-none inset-bs-none origin-top-left"
          style={drawnBehindFrame(preview.placed.placing, preview.placed.size)}
        />
      </span>
    {:else}
      <ListCover
        cover={preview.cover}
        {coverUrl}
        class={["border-0", PICTURE]}
      />
    {/if}
    <Button
      type="button"
      variant="outline"
      data-opens="change-cover"
      onclick={() => {
        cover.change.open();
      }}
    >
      {m.cover_change()}
    </Button>
  </div>
</div>
