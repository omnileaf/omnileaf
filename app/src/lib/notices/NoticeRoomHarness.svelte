<script lang="ts">
  import { untrack } from "svelte";

  import type { Notices } from "./notices";
  import NoticeRoom from "./NoticeRoom.svelte";
  import { setSnackbarRoom } from "./toast-room";
  import Toasts from "./Toasts.svelte";

  let {
    notices,
    belowPx = 0,
    rows,
  }: { notices: Notices; belowPx?: number; rows?: number } = $props();

  setSnackbarRoom(untrack(() => notices.snackbarRoom));
</script>

<div
  data-testid="scroller"
  class="fixed inset-x-none inset-bs-none flex flex-col overflow-y-auto"
  style:inset-block-end="{belowPx}px"
>
  {#if rows === undefined}
    <div class="shrink-0" style:block-size="2000px"></div>
  {:else}
    <div class="flex-1">
      {#each { length: rows }, row (row)}
        <button type="button" class="block" style:block-size="100px">
          Sample row {row + 1}
        </button>
      {/each}
    </div>
  {/if}
  <NoticeRoom />
</div>
<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts {notices} platform="android" theme="light" />
</div>
