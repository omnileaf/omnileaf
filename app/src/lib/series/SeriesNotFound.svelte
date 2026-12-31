<script lang="ts">
  import { FolderSearch, Library } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { actionGroupLook } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { EMPTY_ACTION_GAP } from "#lib/page/empty-action.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import { phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { SERIES_CONTROL } from "./series-control.ts";

  const ICON_SIZE = 16;
  const ELSEWHERE = { group: "", main: "", other: SERIES_CONTROL };

  let { platform }: { platform: Platform } = $props();

  const width = new WindowWidth();
  const isIphone = $derived(phoneOf(platform, width.current) === "ios");
  const actions = $derived(actionGroupLook(platform, width.current, ELSEWHERE));
</script>

{#if isIphone}
  <EmptyState
    icon={FolderSearch}
    title={m.series_not_found()}
    body={m.series_not_found_body()}
    headingLevel={1}
  >
    <div class={[actions.group, EMPTY_ACTION_GAP]}>
      <a href={resolve("/(app)")} class={actions.other}>
        <Library size={ICON_SIZE} aria-hidden="true" />
        {m.series_back_label()}
      </a>
    </div>
  </EmptyState>
{:else}
  <div class="flex flex-col gap-sm">
    <h1 tabindex="-1" class="text-headline font-bold">
      {m.series_not_found()}
    </h1>
    <p class="text-body text-muted">{m.series_not_found_body()}</p>
  </div>
{/if}
