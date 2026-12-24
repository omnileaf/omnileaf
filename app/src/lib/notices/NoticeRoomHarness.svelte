<script lang="ts">
  import { untrack } from "svelte";

  import type { Notices } from "./notices";
  import NoticeRoom from "./NoticeRoom.svelte";
  import { setSnackbarRoom } from "./toast-room";
  import Toasts from "./Toasts.svelte";

  let { notices, belowPx = 0 }: { notices: Notices; belowPx?: number } =
    $props();

  setSnackbarRoom(untrack(() => notices.snackbarRoom));
</script>

<div
  data-testid="scroller"
  class="fixed inset-x-none inset-bs-none overflow-y-auto"
  style:inset-block-end="{belowPx}px"
>
  <div style:block-size="2000px"></div>
  <NoticeRoom />
</div>
<div class="fixed inset-x-none inset-be-none z-notice">
  <Toasts {notices} platform="android" theme="light" />
</div>
